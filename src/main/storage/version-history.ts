import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { nanoid } from 'nanoid'
import type {
  Chapter,
  ChapterSnapshot,
  ChapterSnapshotSummary,
  SnapshotReason
} from '@shared/types'
import { calculateWordCount } from '@shared/utils'
import { getChapterHistoryDir, getChapterSnapshotPath } from './path-utils'
import {
  ensureDir,
  listJsonFiles,
  readExternalJson,
  readJson,
  removeFile,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'

const DEFAULT_MIN_AUTO_INTERVAL_MS = 60_000
const DEFAULT_MIN_AUTO_WORD_DELTA = 50
const DEFAULT_MAX_AUTO_SNAPSHOTS = 50
const DEFAULT_MAX_TOTAL_SNAPSHOTS = 100
const HISTORY_INDEX_FILENAME = 'index.json'
const INDEX_READ_CONCURRENCY = 8

interface ChapterHistoryIndex {
  version: 1
  nextSeq: number
  snapshots: ChapterSnapshotSummary[]
}

export interface CreateSnapshotOptions {
  label?: string
  minAutoIntervalMs?: number
  minAutoWordDelta?: number
  maxAutoSnapshots?: number
  maxTotalSnapshots?: number
  protectedSnapshotIds?: string[]
}

export function computeChapterContentHash(
  chapter: Pick<
    Chapter,
    'title' | 'status' | 'notes' | 'content' | 'sceneBeats' | 'wordCountGoal'
  >
): string {
  const canonical = JSON.stringify({
    title: chapter.title,
    status: chapter.status,
    notes: chapter.notes ?? '',
    wordCountGoal: chapter.wordCountGoal ?? null,
    content: chapter.content,
    sceneBeats: chapter.sceneBeats ?? []
  })

  return createHash('sha256').update(canonical).digest('hex')
}

export async function createChapterSnapshot(
  storagePath: string,
  chapter: Chapter,
  reason: SnapshotReason,
  options: CreateSnapshotOptions = {}
): Promise<ChapterSnapshotSummary | undefined> {
  const historyDir = getChapterHistoryDir(storagePath, chapter.id)

  return withFileLock(historyDir, async () => {
    await ensureDir(historyDir)
    const contentHash = computeChapterContentHash(chapter)
    const wordCount = calculateWordCount(chapter.content)
    const index = await loadOrRebuildHistoryIndexUnlocked(storagePath, chapter.id)
    const latest = index.snapshots[0]

    if (reason === 'auto' && latest) {
      if (latest.contentHash === contentHash) {
        return undefined
      }

      const elapsedMs = Date.now() - Date.parse(latest.createdAt)
      const wordDelta = Math.abs(wordCount - latest.wordCount)
      const minInterval = options.minAutoIntervalMs ?? DEFAULT_MIN_AUTO_INTERVAL_MS
      const minWordDelta = options.minAutoWordDelta ?? DEFAULT_MIN_AUTO_WORD_DELTA

      // Treat negative elapsedMs (system clock jumped backward) as a clock discontinuity and allow the snapshot.
      if (
        Number.isFinite(elapsedMs) &&
        elapsedMs >= 0 &&
        elapsedMs < minInterval &&
        wordDelta < minWordDelta
      ) {
        return undefined
      }
    }

    if (reason === 'pre-sync' && latest && latest.contentHash === contentHash) {
      return latest
    }

    const now = new Date()
    const seq = index.nextSeq + 1
    const snapshotId = `${now.getTime()}-${nanoid(6)}`
    const snapshot: ChapterSnapshot = {
      id: snapshotId,
      seq,
      chapterId: chapter.id,
      bookId: chapter.bookId,
      seriesId: chapter.seriesId,
      createdAt: now.toISOString(),
      reason,
      label: options.label?.trim() || undefined,
      wordCount,
      title: chapter.title,
      contentHash,
      chapter: {
        ...chapter,
        wordCount,
        contentHash
      }
    }

    const snapshotPath = getChapterSnapshotPath(storagePath, chapter.id, snapshotId)
    await writeJsonAtomic(snapshotPath, snapshot)

    const summary = toSnapshotSummary(snapshot)
    const updatedSnapshots = sortSummariesDesc([summary, ...index.snapshots])
    const protectedIds = new Set<string>([snapshotId, ...(options.protectedSnapshotIds ?? [])])
    const prunedSnapshots = await pruneSnapshotsUnlocked(
      storagePath,
      chapter.id,
      updatedSnapshots,
      options.maxAutoSnapshots ?? DEFAULT_MAX_AUTO_SNAPSHOTS,
      options.maxTotalSnapshots ?? DEFAULT_MAX_TOTAL_SNAPSHOTS,
      protectedIds
    )

    await writeHistoryIndexUnlocked(storagePath, chapter.id, {
      version: 1,
      nextSeq: seq,
      snapshots: prunedSnapshots
    })

    return summary
  })
}

export async function listChapterSnapshots(
  storagePath: string,
  chapterId: string
): Promise<ChapterSnapshotSummary[]> {
  const historyDir = getChapterHistoryDir(storagePath, chapterId)
  return withFileLock(historyDir, async () => {
    const index = await loadOrRebuildHistoryIndexUnlocked(storagePath, chapterId)
    return index.snapshots
  })
}

export async function getChapterSnapshot(
  storagePath: string,
  chapterId: string,
  snapshotId: string
): Promise<ChapterSnapshot> {
  const snapshotPath = getChapterSnapshotPath(storagePath, chapterId, snapshotId)
  return readJson<ChapterSnapshot>(snapshotPath)
}

function getHistoryIndexPath(storagePath: string, chapterId: string): string {
  return join(getChapterHistoryDir(storagePath, chapterId), HISTORY_INDEX_FILENAME)
}

async function loadOrRebuildHistoryIndexUnlocked(
  storagePath: string,
  chapterId: string
): Promise<ChapterHistoryIndex> {
  const historyDir = getChapterHistoryDir(storagePath, chapterId)
  const indexPath = getHistoryIndexPath(storagePath, chapterId)
  const snapshotFiles = (await listJsonFiles(historyDir)).filter(
    (filePath) => basename(filePath) !== HISTORY_INDEX_FILENAME
  )

  try {
    const parsed = await readExternalJson<Partial<ChapterHistoryIndex>>(indexPath)
    if (
      parsed &&
      parsed.version === 1 &&
      typeof parsed.nextSeq === 'number' &&
      Number.isInteger(parsed.nextSeq) &&
      parsed.nextSeq >= 0 &&
      Array.isArray(parsed.snapshots) &&
      parsed.snapshots.length === snapshotFiles.length
    ) {
      const fileIds = new Set(snapshotFiles.map((filePath) => basename(filePath, '.json')))
      const seenIds = new Set<string>()
      let maxSeqInIndex = 0
      const indexMatchesDisk = parsed.snapshots.every((snap) => {
        if (!snap?.id || !fileIds.has(snap.id) || seenIds.has(snap.id)) {
          return false
        }
        seenIds.add(snap.id)
        if (typeof snap.seq === 'number') {
          if (!Number.isInteger(snap.seq) || snap.seq < 0) {
            return false
          }
          maxSeqInIndex = Math.max(maxSeqInIndex, snap.seq)
        }
        return true
      })
      if (indexMatchesDisk && parsed.nextSeq >= maxSeqInIndex) {
        return {
          version: 1,
          nextSeq: parsed.nextSeq,
          snapshots: sortSummariesDesc(parsed.snapshots)
        }
      }
    }
  } catch {
    // Missing or stale index — rebuild from snapshot files below.
  }

  const summaries: ChapterSnapshotSummary[] = []
  for (let i = 0; i < snapshotFiles.length; i += INDEX_READ_CONCURRENCY) {
    const batch = snapshotFiles.slice(i, i + INDEX_READ_CONCURRENCY)
    const batchResults = await Promise.all(
      batch.map(async (filePath) => {
        try {
          const snapshot = await readJson<ChapterSnapshot>(filePath)
          return toSnapshotSummary(snapshot)
        } catch {
          return undefined
        }
      })
    )
    for (const item of batchResults) {
      if (item?.id) {
        summaries.push(item)
      }
    }
  }

  const sorted = sortSummariesDesc(summaries)
  const maxSeq = sorted.reduce((max, item) => Math.max(max, item.seq ?? 0), 0)
  const rebuilt: ChapterHistoryIndex = {
    version: 1,
    nextSeq: Math.max(maxSeq, sorted.length),
    snapshots: sorted
  }

  if (sorted.length > 0) {
    await writeHistoryIndexUnlocked(storagePath, chapterId, rebuilt).catch(() => undefined)
  }

  return rebuilt
}

async function writeHistoryIndexUnlocked(
  storagePath: string,
  chapterId: string,
  index: ChapterHistoryIndex
): Promise<void> {
  await writeJsonAtomic(getHistoryIndexPath(storagePath, chapterId), index)
}

function sortSummariesDesc(summaries: ChapterSnapshotSummary[]): ChapterSnapshotSummary[] {
  return [...summaries].sort((left, right) => {
    const leftHasSeq = typeof left.seq === 'number'
    const rightHasSeq = typeof right.seq === 'number'
    // Monotonically sequenced snapshots always sort newer than unsequenced legacy snapshots,
    // preventing future-dated legacy checkpoints from outranking newly created safety backups.
    if (leftHasSeq && rightHasSeq && left.seq !== right.seq) {
      return (right.seq as number) - (left.seq as number)
    }
    if (leftHasSeq !== rightHasSeq) {
      return leftHasSeq ? -1 : 1
    }
    const timeDiff = Date.parse(right.createdAt) - Date.parse(left.createdAt)
    if (Number.isFinite(timeDiff) && timeDiff !== 0) {
      return timeDiff
    }
    return right.id.localeCompare(left.id)
  })
}

async function pruneSnapshotsUnlocked(
  storagePath: string,
  chapterId: string,
  all: ChapterSnapshotSummary[],
  maxAutoSnapshots: number,
  maxTotalSnapshots: number,
  protectedIds: Set<string> = new Set()
): Promise<ChapterSnapshotSummary[]> {
  const autoSnapshots = all.filter((item) => item.reason === 'auto')
  const toDelete = new Set<string>()

  if (autoSnapshots.length > maxAutoSnapshots) {
    for (const stale of autoSnapshots.slice(maxAutoSnapshots)) {
      if (!protectedIds.has(stale.id)) {
        toDelete.add(stale.id)
      }
    }
  }

  const remaining = all.filter((item) => !toDelete.has(item.id))
  if (remaining.length > maxTotalSnapshots) {
    // Evict disposable 'auto' snapshots first, and never evict checkpoints protected by the current operation.
    const excessCount = remaining.length - maxTotalSnapshots
    const evictionOrder = [
      ...remaining.filter((item) => item.reason === 'auto' && !protectedIds.has(item.id)).reverse(),
      ...remaining.filter((item) => item.reason !== 'auto' && !protectedIds.has(item.id)).reverse()
    ]
    for (const overflow of evictionOrder.slice(0, excessCount)) {
      toDelete.add(overflow.id)
    }
  }

  for (const snapshotId of toDelete) {
    await removeFile(getChapterSnapshotPath(storagePath, chapterId, snapshotId))
  }

  return all.filter((item) => !toDelete.has(item.id))
}

function toSnapshotSummary(snapshot: ChapterSnapshot): ChapterSnapshotSummary {
  const { chapter: _chapter, ...summary } = snapshot
  void _chapter
  return summary
}
