import { nanoid } from 'nanoid'
import { EMPTY_DOC } from '@shared/types'
import type {
  Chapter,
  ChapterInput,
  ChapterRestoreResult,
  ChapterSaveInput,
  ChapterSaveResult,
  ChapterStatus,
  ChapterSummary
} from '@shared/types'
import { calculateWordCount, normalizeSceneBeat } from '@shared/utils'
import {
  fileExists,
  getRecordedHealthIssues,
  listJsonFiles,
  readJson,
  removeFile,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import { getBook, writeBookUnlocked } from './book-storage'
import { getBookFilePath, getChapterFilePath, getChaptersDir } from './path-utils'
import {
  computeChapterContentHash,
  createChapterSnapshot,
  getChapterSnapshot
} from './version-history'

export async function listChapterSummaries(
  storagePath: string,
  seriesId: string,
  bookId: string
): Promise<ChapterSummary[]> {
  const chapters = await listChapters(storagePath, seriesId, bookId)
  return chapters.map(toChapterSummary)
}

export async function listChapters(
  storagePath: string,
  seriesId: string,
  bookId: string,
  options: { strict?: boolean } = {}
): Promise<Chapter[]> {
  const chapterFiles = await listJsonFiles(getChaptersDir(storagePath, seriesId, bookId))
  let chapterOrder: string[] = []
  try {
    const book = await getBook(storagePath, seriesId, bookId)
    chapterOrder = book.chapterOrder ?? []
  } catch (error) {
    if (options.strict) {
      throw error
    }
    chapterOrder = []
  }

  const orderIndex = new Map(chapterOrder.map((id, index) => [id, index]))

  const chapters = await Promise.all(
    chapterFiles.map(async (chapterFile) => {
      try {
        return normalizeChapter(await readJson<Chapter>(chapterFile))
      } catch (error) {
        if (options.strict) {
          throw error
        }
        return undefined
      }
    })
  )

  const loaded = chapters.filter((entry): entry is Chapter => Boolean(entry))

  if (options.strict && chapterOrder.length > 0) {
    const loadedIds = new Set(loaded.map((chapter) => chapter.id))
    const missingOrdered = chapterOrder.filter((id) => !loadedIds.has(id))
    if (missingOrdered.length > 0) {
      throw new Error(
        `Missing or unreadable chapter(s) in book order: ${missingOrdered.join(', ')}`
      )
    }
  }

  return loaded.sort((left, right) => {
      const leftOrder = orderIndex.get(left.id)
      const rightOrder = orderIndex.get(right.id)
      if (leftOrder !== undefined && rightOrder !== undefined && leftOrder !== rightOrder) {
        return leftOrder - rightOrder
      }
      if (leftOrder !== undefined && rightOrder === undefined) {
        return -1
      }
      if (leftOrder === undefined && rightOrder !== undefined) {
        return 1
      }
      return left.sortOrder - right.sortOrder || left.title.localeCompare(right.title)
    })
}

export async function getChapter(
  storagePath: string,
  seriesId: string,
  bookId: string,
  chapterId: string
): Promise<Chapter> {
  const chapter = await readJson<Chapter>(
    getChapterFilePath(storagePath, seriesId, bookId, chapterId)
  )
  return normalizeChapter(chapter)
}

export async function createChapter(
  storagePath: string,
  input: ChapterInput
): Promise<ChapterSummary> {
  const bookFilePath = getBookFilePath(storagePath, input.seriesId, input.bookId)

  return withFileLock(bookFilePath, async () => {
    const book = await getBook(storagePath, input.seriesId, input.bookId)
    const chapterId = nanoid(12)
    const now = new Date().toISOString()
    const nextChapter = normalizeChapter({
      id: chapterId,
      bookId: input.bookId,
      seriesId: input.seriesId,
      title: input.title,
      status: 'planned',
      sortOrder: book.chapterOrder.length,
      createdAt: now,
      updatedAt: now,
      revision: 1,
      sceneBeats: [],
      content: EMPTY_DOC,
      wordCount: 0
    })

    const chapterFilePath = getChapterFilePath(storagePath, input.seriesId, input.bookId, chapterId)
    await writeJsonAtomic(chapterFilePath, nextChapter)

    if (!book.chapterOrder.includes(chapterId)) {
      await writeBookUnlocked(storagePath, {
        ...book,
        chapterOrder: [...book.chapterOrder, chapterId]
      })
    }

    return toChapterSummary(nextChapter)
  })
}

export async function updateChapter(storagePath: string, chapter: Chapter): Promise<ChapterSummary> {
  const result = await saveChapterWithConflictCheck(storagePath, {
    chapter,
    force: true
  })

  if (!result.saveResult.ok) {
    throw new Error(result.saveResult.conflict.message)
  }

  return result.saveResult.summary
}

export async function patchChapterStatus(
  storagePath: string,
  input: {
    seriesId: string
    bookId: string
    chapterId: string
    status: ChapterStatus
  }
): Promise<ChapterSummary> {
  const chapterPath = getChapterFilePath(
    storagePath,
    input.seriesId,
    input.bookId,
    input.chapterId
  )

  return withFileLock(chapterPath, async () => {
    const existing = normalizeChapter(await readJson<Chapter>(chapterPath))
    const nextChapter = normalizeChapter({
      ...existing,
      status: input.status,
      revision: (existing.revision ?? 0) + 1,
      updatedAt: new Date().toISOString()
    })
    await writeJsonAtomic(chapterPath, nextChapter)
    return toChapterSummary(nextChapter)
  })
}

export async function patchChapterNotes(
  storagePath: string,
  input: {
    seriesId: string
    bookId: string
    chapterId: string
    transformNotes: (currentNotes: string | undefined) => string
  }
): Promise<ChapterSummary | undefined> {
  const chapterPath = getChapterFilePath(
    storagePath,
    input.seriesId,
    input.bookId,
    input.chapterId
  )

  return withFileLock(chapterPath, async () => {
    if (!(await fileExists(chapterPath))) {
      return undefined
    }
    const existing = normalizeChapter(await readJson<Chapter>(chapterPath))
    const nextNotes = input.transformNotes(existing.notes)
    if (nextNotes === existing.notes) {
      return toChapterSummary(existing)
    }
    const nextChapter = normalizeChapter({
      ...existing,
      notes: nextNotes,
      revision: (existing.revision ?? 0) + 1,
      updatedAt: new Date().toISOString()
    })
    await writeJsonAtomic(chapterPath, nextChapter)
    return toChapterSummary(nextChapter)
  })
}

export async function saveChapterWithConflictCheck(
  storagePath: string,
  input: ChapterSaveInput
): Promise<{
  saveResult: ChapterSaveResult
  savedChapter?: Chapter
  previousWordCount: number
}> {
  const {
    chapter,
    expectedRevision,
    expectedUpdatedAt,
    expectedContentHash,
    force = false
  } = input
  const chapterPath = getChapterFilePath(storagePath, chapter.seriesId, chapter.bookId, chapter.id)

  return withFileLock(chapterPath, async () => {
    let existing: Chapter | undefined
    try {
      existing = normalizeChapter(await readJson<Chapter>(chapterPath))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code === 'ENOENT') {
        existing = undefined
      } else if (force && error instanceof SyntaxError) {
        existing = undefined
      } else {
        throw error
      }
    }
    const previousWordCount = existing?.wordCount ?? 0

    const incomingNormalized = normalizeChapter(chapter)
    const incomingHash = computeChapterContentHash(incomingNormalized)

    if (
      !force &&
      !existing &&
      (expectedRevision !== undefined ||
        expectedUpdatedAt !== undefined ||
        expectedContentHash !== undefined)
    ) {
      throw new Error('This chapter was deleted from disk.')
    }

    if (!force && existing) {
      // Recompute disk hash directly from existing content so external edits that leave
      // revision/updatedAt unchanged are still detected and never silently overwritten.
      const existingHash = computeChapterContentHash(existing)
      const revisionMismatch =
        expectedRevision !== undefined && (existing.revision ?? 0) !== expectedRevision
      const updatedAtMismatch =
        expectedUpdatedAt !== undefined && existing.updatedAt !== expectedUpdatedAt
      const contentHashMismatch =
        expectedContentHash !== undefined && existingHash !== expectedContentHash

      if ((revisionMismatch || updatedAtMismatch || contentHashMismatch) && existingHash !== incomingHash) {
        const localSnapshot = await createChapterSnapshot(
          storagePath,
          incomingNormalized,
          'conflict-local',
          { label: 'Unsaved local draft (conflict)' }
        )
        const remoteSnapshot = await createChapterSnapshot(
          storagePath,
          existing,
          'conflict-remote',
          { label: 'On-disk version (conflict)' }
        )

        return {
          previousWordCount,
          saveResult: {
            ok: false,
            conflict: {
              code: 'CHAPTER_CONFLICT',
              message:
                'This chapter was modified outside this window since you opened it. Both versions have been saved to Version History.',
              diskChapter: existing,
              localSnapshotId: localSnapshot?.id,
              remoteSnapshotId: remoteSnapshot?.id
            }
          }
        }
      }
    }

    const nextRevision = (existing?.revision ?? chapter.revision ?? 0) + 1
    const nextChapter = normalizeChapter({
      ...incomingNormalized,
      revision: nextRevision,
      contentHash: incomingHash,
      updatedAt: new Date().toISOString()
    })

    await writeJsonAtomic(chapterPath, nextChapter)

    // Snapshot automatically according to time/word-delta thresholds, surfacing any durability error as a warning.
    let historyWarning: string | undefined
    try {
      await createChapterSnapshot(storagePath, nextChapter, 'auto')
    } catch (historyError) {
      historyWarning = `Chapter saved, but automatic history snapshot failed: ${
        historyError instanceof Error ? historyError.message : String(historyError)
      }`
    }

    return {
      previousWordCount,
      savedChapter: nextChapter,
      saveResult: {
        ok: true,
        summary: toChapterSummary(nextChapter),
        warning: historyWarning
      }
    }
  })
}

export async function restoreChapterFromSnapshot(
  storagePath: string,
  input: {
    seriesId: string
    bookId: string
    chapterId: string
    snapshotId: string
    unsavedCurrentChapter?: Chapter
  }
): Promise<ChapterRestoreResult> {
  const chapterPath = getChapterFilePath(
    storagePath,
    input.seriesId,
    input.bookId,
    input.chapterId
  )

  return withFileLock(chapterPath, async () => {
    const snapshot = await getChapterSnapshot(storagePath, input.chapterId, input.snapshotId)
    let currentOnDisk: Chapter | undefined
    try {
      currentOnDisk = normalizeChapter(await readJson<Chapter>(chapterPath))
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT' && !(error instanceof SyntaxError)) {
        throw error
      }
      currentOnDisk = undefined
    }

    const unsavedNormalized = input.unsavedCurrentChapter
      ? normalizeChapter(input.unsavedCurrentChapter)
      : undefined
    const diskHash = currentOnDisk ? computeChapterContentHash(currentOnDisk) : undefined
    const unsavedHash = unsavedNormalized
      ? computeChapterContentHash(unsavedNormalized)
      : undefined

    let preRestoreSnapshotId: string | undefined
    let diskPreRestoreSnapshotId: string | undefined

    // Snapshot BOTH distinct versions when an unsaved draft and a newer disk version both exist.
    if (currentOnDisk && (!unsavedNormalized || diskHash !== unsavedHash)) {
      const diskBackup = await createChapterSnapshot(storagePath, currentOnDisk, 'pre-restore', {
        label: unsavedNormalized
          ? `On-disk version before restoring ${snapshot.label || snapshot.createdAt}`
          : `Before restoring ${snapshot.label || snapshot.createdAt}`
      })
      diskPreRestoreSnapshotId = diskBackup?.id
      if (!unsavedNormalized) {
        preRestoreSnapshotId = diskBackup?.id
      }
    }

    if (unsavedNormalized) {
      const draftBackup = await createChapterSnapshot(
        storagePath,
        unsavedNormalized,
        'pre-restore',
        {
          label: `Unsaved draft before restoring ${snapshot.label || snapshot.createdAt}`,
          protectedSnapshotIds: diskPreRestoreSnapshotId ? [diskPreRestoreSnapshotId] : undefined
        }
      )
      preRestoreSnapshotId = draftBackup?.id
    }

    const restoredChapter = normalizeChapter({
      ...snapshot.chapter,
      id: input.chapterId,
      seriesId: input.seriesId,
      bookId: input.bookId,
      sortOrder: currentOnDisk?.sortOrder ?? snapshot.chapter.sortOrder,
      createdAt: currentOnDisk?.createdAt ?? snapshot.chapter.createdAt,
      revision: (currentOnDisk?.revision ?? snapshot.chapter.revision ?? 0) + 1,
      updatedAt: new Date().toISOString()
    })
    restoredChapter.contentHash = computeChapterContentHash(restoredChapter)

    await writeJsonAtomic(chapterPath, restoredChapter)

    return {
      chapter: restoredChapter,
      summary: toChapterSummary(restoredChapter),
      preRestoreSnapshotId,
      diskPreRestoreSnapshotId
    }
  })
}

export async function deleteChapter(
  storagePath: string,
  input: {
    seriesId: string
    bookId: string
    chapterId: string
    unsavedCurrentChapter?: Chapter
  }
): Promise<void> {
  const bookFilePath = getBookFilePath(storagePath, input.seriesId, input.bookId)
  const chapterPath = getChapterFilePath(
    storagePath,
    input.seriesId,
    input.bookId,
    input.chapterId
  )

  await withFileLock(bookFilePath, async () => {
    await withFileLock(chapterPath, async () => {
      const unsavedNormalized = input.unsavedCurrentChapter
        ? normalizeChapter(input.unsavedCurrentChapter)
        : undefined
      let existingOnDisk: Chapter | undefined

      try {
        existingOnDisk = normalizeChapter(await readJson<Chapter>(chapterPath))
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code === 'ENOENT') {
          existingOnDisk = undefined
        } else if (error instanceof SyntaxError) {
          // Verify quarantine actually preserved the corrupt file (moved it away or wrote a confirmed backupPath)
          // before allowing deletion to proceed.
          const stillOnDisk = await fileExists(chapterPath)
          const hasConfirmedBackup = getRecordedHealthIssues().some(
            (issue) => issue.kind === 'corrupt-file' && issue.path === chapterPath && Boolean(issue.backupPath)
          )
          if (stillOnDisk && !hasConfirmedBackup) {
            throw new Error(
              'Aborted chapter deletion: corrupt chapter file could not be backed up to quarantine.'
            )
          }
          existingOnDisk = undefined
        } else {
          // Abort deletion on transient I/O or permission errors rather than deleting without a backup.
          throw error
        }
      }

      const unsavedHash = unsavedNormalized
        ? computeChapterContentHash(unsavedNormalized)
        : undefined
      const diskHash = existingOnDisk ? computeChapterContentHash(existingOnDisk) : undefined

      // Fail closed: if creating the promised backup snapshot fails (e.g. ENOSPC), abort deletion!
      // Snapshot the disk version first and the unsaved draft second (protecting the first backup from eviction).
      let diskBackupId: string | undefined
      if (existingOnDisk && (!unsavedNormalized || diskHash !== unsavedHash)) {
        const snap = await createChapterSnapshot(storagePath, existingOnDisk, 'manual', {
          label: `Backup before deleting "${existingOnDisk.title}"`
        })
        if (!snap) {
          throw new Error('Aborted chapter deletion: failed to create disk backup snapshot')
        }
        diskBackupId = snap.id
      }

      if (unsavedNormalized) {
        const snap = await createChapterSnapshot(storagePath, unsavedNormalized, 'manual', {
          label: `Backup before deleting "${unsavedNormalized.title}"`,
          protectedSnapshotIds: diskBackupId ? [diskBackupId] : undefined
        })
        if (!snap) {
          throw new Error('Aborted chapter deletion: failed to create backup snapshot')
        }
      }

      if (await fileExists(chapterPath)) {
        await removeFile(chapterPath)
      }
    })

    try {
      const book = await getBook(storagePath, input.seriesId, input.bookId)
      const nextOrder = book.chapterOrder.filter((id) => id !== input.chapterId)
      await writeBookUnlocked(storagePath, {
        ...book,
        chapterOrder: nextOrder
      })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') {
        throw error
      }
    }
  })
}

export async function reorderChapters(
  storagePath: string,
  input: { seriesId: string; bookId: string; chapterOrder: string[] }
): Promise<ChapterSummary[]> {
  const bookFilePath = getBookFilePath(storagePath, input.seriesId, input.bookId)

  await withFileLock(bookFilePath, async () => {
    const book = await getBook(storagePath, input.seriesId, input.bookId)
    // Preserve any chapter IDs concurrently added on disk that aren't in the caller's stale list.
    const requestedSet = new Set(input.chapterOrder)
    const missingFromRequest = book.chapterOrder.filter((id) => !requestedSet.has(id))
    const mergedOrder = [...input.chapterOrder, ...missingFromRequest]
    await writeBookUnlocked(storagePath, {
      ...book,
      chapterOrder: mergedOrder
    })
  })

  return listChapterSummaries(storagePath, input.seriesId, input.bookId)
}

export function normalizeChapter(chapter: Chapter): Chapter {
  const wordCount = calculateWordCount(chapter.content)
  const normalized: Chapter = {
    ...chapter,
    revision: typeof chapter.revision === 'number' ? chapter.revision : 0,
    sceneBeats: (chapter.sceneBeats ?? [])
      .filter((beat): beat is Chapter['sceneBeats'][number] => Boolean(beat?.id))
      .map((beat) => normalizeSceneBeat(beat)),
    content: chapter.content ?? EMPTY_DOC,
    wordCount
  }

  // Always recompute contentHash from actual content on load so external edits without hash updates are caught.
  return {
    ...normalized,
    contentHash: computeChapterContentHash(normalized)
  }
}

export function toChapterSummary(chapter: Chapter): ChapterSummary {
  const { content, ...summary } = chapter
  return {
    ...summary,
    wordCount: calculateWordCount(content)
  }
}
