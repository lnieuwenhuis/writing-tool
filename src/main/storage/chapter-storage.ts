import { nanoid } from 'nanoid'
import { EMPTY_DOC } from '@shared/types'
import type {
  Chapter,
  ChapterInput,
  ChapterRestoreResult,
  ChapterSaveInput,
  ChapterSaveResult,
  ChapterSummary
} from '@shared/types'
import { calculateWordCount, normalizeSceneBeat } from '@shared/utils'
import {
  fileExists,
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
  bookId: string
): Promise<Chapter[]> {
  const chapterFiles = await listJsonFiles(getChaptersDir(storagePath, seriesId, bookId))
  let chapterOrder: string[] = []
  try {
    const book = await getBook(storagePath, seriesId, bookId)
    chapterOrder = book.chapterOrder ?? []
  } catch {
    chapterOrder = []
  }

  const orderIndex = new Map(chapterOrder.map((id, index) => [id, index]))

  const chapters = await Promise.all(
    chapterFiles.map(async (chapterFile) => {
      try {
        return normalizeChapter(await readJson<Chapter>(chapterFile))
      } catch {
        return undefined
      }
    })
  )

  return chapters
    .filter((entry): entry is Chapter => Boolean(entry))
    .sort((left, right) => {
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

export async function saveChapterWithConflictCheck(
  storagePath: string,
  input: ChapterSaveInput
): Promise<{
  saveResult: ChapterSaveResult
  savedChapter?: Chapter
  previousWordCount: number
}> {
  const { chapter, expectedRevision, expectedUpdatedAt, force = false } = input
  const chapterPath = getChapterFilePath(storagePath, chapter.seriesId, chapter.bookId, chapter.id)

  return withFileLock(chapterPath, async () => {
    let existing: Chapter | undefined
    if (await fileExists(chapterPath)) {
      try {
        existing = normalizeChapter(await readJson<Chapter>(chapterPath))
      } catch (error) {
        if (!force) {
          throw error
        }
        existing = undefined
      }
    }
    const previousWordCount = existing?.wordCount ?? 0

    const incomingNormalized = normalizeChapter(chapter)
    const incomingHash = computeChapterContentHash(incomingNormalized)

    if (
      !force &&
      !existing &&
      (expectedRevision !== undefined || expectedUpdatedAt !== undefined)
    ) {
      throw new Error('This chapter was deleted from disk.')
    }

    if (!force && existing) {
      // Always recompute hash from existing content so external edits without updating contentHash are caught.
      const existingHash = computeChapterContentHash(existing)
      const revisionMismatch =
        expectedRevision !== undefined && (existing.revision ?? 0) !== expectedRevision
      const updatedAtMismatch =
        expectedUpdatedAt !== undefined && existing.updatedAt !== expectedUpdatedAt

      if ((revisionMismatch || updatedAtMismatch) && existingHash !== incomingHash) {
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

    // Snapshot automatically according to time/word-delta thresholds (deduplicated by hash).
    await createChapterSnapshot(storagePath, nextChapter, 'auto').catch(() => undefined)

    return {
      previousWordCount,
      savedChapter: nextChapter,
      saveResult: {
        ok: true,
        summary: toChapterSummary(nextChapter)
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
    if (await fileExists(chapterPath)) {
      try {
        currentOnDisk = normalizeChapter(await readJson<Chapter>(chapterPath))
      } catch {
        currentOnDisk = undefined
      }
    }

    const chapterToBackUp = input.unsavedCurrentChapter
      ? normalizeChapter(input.unsavedCurrentChapter)
      : currentOnDisk

    let preRestoreSnapshotId: string | undefined
    if (chapterToBackUp) {
      const preRestore = await createChapterSnapshot(storagePath, chapterToBackUp, 'pre-restore', {
        label: `Before restoring ${snapshot.label || snapshot.createdAt}`
      })
      preRestoreSnapshotId = preRestore?.id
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
      preRestoreSnapshotId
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
      if (input.unsavedCurrentChapter) {
        const unsaved = normalizeChapter(input.unsavedCurrentChapter)
        await createChapterSnapshot(storagePath, unsaved, 'manual', {
          label: `Backup before deleting "${unsaved.title}"`
        })
      }

      if (await fileExists(chapterPath)) {
        if (!input.unsavedCurrentChapter) {
          try {
            const existing = normalizeChapter(await readJson<Chapter>(chapterPath))
            await createChapterSnapshot(storagePath, existing, 'manual', {
              label: `Backup before deleting "${existing.title}"`
            })
          } catch {
            // Proceed with deletion even if corrupt.
          }
        }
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
    } catch {
      // Book may already be removed.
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
    await writeBookUnlocked(storagePath, {
      ...book,
      chapterOrder: input.chapterOrder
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

  return {
    ...normalized,
    contentHash: chapter.contentHash ?? computeChapterContentHash(normalized)
  }
}

export function toChapterSummary(chapter: Chapter): ChapterSummary {
  const { content, ...summary } = chapter
  return {
    ...summary,
    wordCount: calculateWordCount(content)
  }
}
