import { nanoid } from 'nanoid'
import { EMPTY_DOC } from '@shared/types'
import type { Chapter, ChapterInput, ChapterSummary } from '@shared/types'
import { calculateWordCount, normalizeSceneBeat } from '@shared/utils'
import { listJsonFiles, readJson, writeJsonAtomic } from './storage-engine'
import { getBook, updateBook } from './book-storage'
import { getChapterFilePath, getChaptersDir } from './path-utils'

export async function listChapterSummaries(storagePath: string, seriesId: string, bookId: string): Promise<ChapterSummary[]> {
  const chapters = await listChapters(storagePath, seriesId, bookId)
  return chapters.sort((left, right) => left.sortOrder - right.sortOrder).map(toChapterSummary)
}

export async function listChapters(storagePath: string, seriesId: string, bookId: string): Promise<Chapter[]> {
  const chapterFiles = await listJsonFiles(getChaptersDir(storagePath, seriesId, bookId))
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
    .sort((left, right) => left.sortOrder - right.sortOrder)
}

export async function getChapter(
  storagePath: string,
  seriesId: string,
  bookId: string,
  chapterId: string
): Promise<Chapter> {
  const chapter = await readJson<Chapter>(getChapterFilePath(storagePath, seriesId, bookId, chapterId))
  return normalizeChapter(chapter)
}

export async function createChapter(storagePath: string, input: ChapterInput): Promise<ChapterSummary> {
  const book = await getBook(storagePath, input.seriesId, input.bookId)
  const chapterId = nanoid(12)
  const now = new Date().toISOString()
  const nextChapter: Chapter = {
    id: chapterId,
    bookId: input.bookId,
    seriesId: input.seriesId,
    title: input.title,
    status: 'planned',
    sortOrder: book.chapterOrder.length,
    createdAt: now,
    updatedAt: now,
    sceneBeats: [],
    content: EMPTY_DOC,
    wordCount: 0
  }

  await writeJsonAtomic(getChapterFilePath(storagePath, input.seriesId, input.bookId, chapterId), nextChapter)
  if (!book.chapterOrder.includes(chapterId)) {
    await updateBook(storagePath, {
      ...book,
      chapterOrder: [...book.chapterOrder, chapterId]
    })
  }

  return toChapterSummary(nextChapter)
}

export async function updateChapter(storagePath: string, chapter: Chapter): Promise<ChapterSummary> {
  const normalized = normalizeChapter({
    ...chapter,
    updatedAt: new Date().toISOString()
  })
  await writeJsonAtomic(
    getChapterFilePath(storagePath, chapter.seriesId, chapter.bookId, chapter.id),
    normalized
  )
  return toChapterSummary(normalized)
}

export function normalizeChapter(chapter: Chapter): Chapter {
  const wordCount = calculateWordCount(chapter.content)
  return {
    ...chapter,
    sceneBeats: (chapter.sceneBeats ?? [])
      .filter((beat): beat is Chapter['sceneBeats'][number] => Boolean(beat?.id))
      .map((beat) => normalizeSceneBeat(beat)),
    content: chapter.content ?? EMPTY_DOC,
    wordCount
  }
}

function toChapterSummary(chapter: Chapter): ChapterSummary {
  const { content, ...summary } = chapter
  return {
    ...summary,
    wordCount: calculateWordCount(content)
  }
}
