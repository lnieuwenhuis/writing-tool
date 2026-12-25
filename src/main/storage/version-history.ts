import { createHash } from 'node:crypto'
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
  readJson,
  removeFile,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'

const DEFAULT_MIN_AUTO_INTERVAL_MS = 60_000
const DEFAULT_MIN_AUTO_WORD_DELTA = 50
const DEFAULT_MAX_AUTO_SNAPSHOTS = 50
const DEFAULT_MAX_TOTAL_SNAPSHOTS = 100

export interface CreateSnapshotOptions {
  label?: string
  minAutoIntervalMs?: number
  minAutoWordDelta?: number
  maxAutoSnapshots?: number
  maxTotalSnapshots?: number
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
    const existingSummaries = await listChapterSnapshotsUnlocked(storagePath, chapter.id)
    const latest = existingSummaries[0]

    if (reason === 'auto' && latest) {
      if (latest.contentHash === contentHash) {
        return undefined
      }

      const elapsedMs = Date.now() - Date.parse(latest.createdAt)
      const wordDelta = Math.abs(wordCount - latest.wordCount)
      const minInterval = options.minAutoIntervalMs ?? DEFAULT_MIN_AUTO_INTERVAL_MS
      const minWordDelta = options.minAutoWordDelta ?? DEFAULT_MIN_AUTO_WORD_DELTA

      if (Number.isFinite(elapsedMs) && elapsedMs < minInterval && wordDelta < minWordDelta) {
        return undefined
      }
    }

    if (reason === 'pre-sync' && latest && latest.contentHash === contentHash) {
      return latest
    }

    const now = new Date()
    const snapshotId = `${now.getTime()}-${nanoid(6)}`
    const snapshot: ChapterSnapshot = {
      id: snapshotId,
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

    await pruneSnapshotsUnlocked(
      storagePath,
      chapter.id,
      options.maxAutoSnapshots ?? DEFAULT_MAX_AUTO_SNAPSHOTS,
      options.maxTotalSnapshots ?? DEFAULT_MAX_TOTAL_SNAPSHOTS
    )

    return toSnapshotSummary(snapshot)
  })
}

export async function listChapterSnapshots(
  storagePath: string,
  chapterId: string
): Promise<ChapterSnapshotSummary[]> {
  const historyDir = getChapterHistoryDir(storagePath, chapterId)
  return withFileLock(historyDir, () => listChapterSnapshotsUnlocked(storagePath, chapterId))
}

export async function getChapterSnapshot(
  storagePath: string,
  chapterId: string,
  snapshotId: string
): Promise<ChapterSnapshot> {
  const snapshotPath = getChapterSnapshotPath(storagePath, chapterId, snapshotId)
  return readJson<ChapterSnapshot>(snapshotPath)
}

async function listChapterSnapshotsUnlocked(
  storagePath: string,
  chapterId: string
): Promise<ChapterSnapshotSummary[]> {
  const historyDir = getChapterHistoryDir(storagePath, chapterId)
  const files = await listJsonFiles(historyDir)
  const snapshots = await Promise.all(
    files.map(async (filePath) => {
      try {
        const snapshot = await readJson<ChapterSnapshot>(filePath)
        return toSnapshotSummary(snapshot)
      } catch {
        return undefined
      }
    })
  )

  return snapshots
    .filter((entry): entry is ChapterSnapshotSummary => Boolean(entry?.id))
    .sort((left, right) => {
      const timeDiff = Date.parse(right.createdAt) - Date.parse(left.createdAt)
      if (timeDiff !== 0) {
        return timeDiff
      }
      return right.id.localeCompare(left.id)
    })
}

async function pruneSnapshotsUnlocked(
  storagePath: string,
  chapterId: string,
  maxAutoSnapshots: number,
  maxTotalSnapshots: number
): Promise<void> {
  const all = await listChapterSnapshotsUnlocked(storagePath, chapterId)
  const autoSnapshots = all.filter((item) => item.reason === 'auto')
  const toDelete = new Set<string>()

  if (autoSnapshots.length > maxAutoSnapshots) {
    for (const stale of autoSnapshots.slice(maxAutoSnapshots)) {
      toDelete.add(stale.id)
    }
  }

  const remaining = all.filter((item) => !toDelete.has(item.id))
  if (remaining.length > maxTotalSnapshots) {
    // Evict disposable 'auto' snapshots first before ever touching manual/pre-restore/conflict checkpoints.
    const excessCount = remaining.length - maxTotalSnapshots
    const evictionOrder = [
      ...remaining.filter((item) => item.reason === 'auto').reverse(),
      ...remaining.filter((item) => item.reason !== 'auto').reverse()
    ]
    for (const overflow of evictionOrder.slice(0, excessCount)) {
      toDelete.add(overflow.id)
    }
  }

  for (const snapshotId of toDelete) {
    await removeFile(getChapterSnapshotPath(storagePath, chapterId, snapshotId))
  }
}

function toSnapshotSummary(snapshot: ChapterSnapshot): ChapterSnapshotSummary {
  const { chapter: _chapter, ...summary } = snapshot
  void _chapter
  return summary
}
