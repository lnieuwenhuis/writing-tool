import { nanoid } from 'nanoid'
import { DEFAULT_BOOK_BIBLE_CATEGORIES } from '@shared/types'
import type { Book, BookInput } from '@shared/types'
import {
  ensureDir,
  listSubdirectories,
  readJson,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import { getBookDir, getBookFilePath, getBooksDir, getSeriesFilePath } from './path-utils'
import { getSeries, writeSeriesUnlocked } from './series-storage'

export async function listBooks(storagePath: string, seriesId: string): Promise<Book[]> {
  const booksDir = getBooksDir(storagePath, seriesId)
  const bookIds = await listSubdirectories(booksDir)
  let bookOrder: string[] = []
  try {
    const series = await getSeries(storagePath, seriesId)
    bookOrder = series.bookOrder ?? []
  } catch {
    bookOrder = []
  }

  const orderIndex = new Map(bookOrder.map((id, index) => [id, index]))

  const books = await Promise.all(
    bookIds
      .filter((id) => !id.startsWith('.'))
      .map(async (bookId) => {
        try {
          return await readJson<Book>(getBookFilePath(storagePath, seriesId, bookId))
        } catch {
          return undefined
        }
      })
  )

  return books
    .filter((entry): entry is Book => Boolean(entry))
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
      return left.title.localeCompare(right.title)
    })
}

export async function getBook(
  storagePath: string,
  seriesId: string,
  bookId: string
): Promise<Book> {
  return readJson<Book>(getBookFilePath(storagePath, seriesId, bookId))
}

export async function createBook(storagePath: string, input: BookInput): Promise<Book> {
  const seriesFilePath = getSeriesFilePath(storagePath, input.seriesId)

  return withFileLock(seriesFilePath, async () => {
    const bookId = nanoid(12)
    const now = new Date().toISOString()
    const nextBook: Book = {
      id: bookId,
      seriesId: input.seriesId,
      title: input.title,
      subtitle: input.subtitle,
      description: input.description ?? '',
      createdAt: now,
      updatedAt: now,
      chapterOrder: [],
      bibleCategories: DEFAULT_BOOK_BIBLE_CATEGORIES.map((category) => ({ ...category })),
      wordCountGoal: input.wordCountGoal
    }

    const bookDir = getBookDir(storagePath, input.seriesId, bookId)
    await ensureDir(bookDir)
    await ensureDir(`${bookDir}/bible`)
    await ensureDir(`${bookDir}/chapters`)
    await writeJsonAtomic(getBookFilePath(storagePath, input.seriesId, bookId), nextBook)

    const series = await getSeries(storagePath, input.seriesId)
    if (!series.bookOrder.includes(bookId)) {
      await writeJsonAtomic(seriesFilePath, {
        ...series,
        bookOrder: [...series.bookOrder, bookId],
        updatedAt: new Date().toISOString()
      })
    }

    return nextBook
  })
}

export async function writeBookUnlocked(storagePath: string, book: Book): Promise<Book> {
  const bookFilePath = getBookFilePath(storagePath, book.seriesId, book.id)
  const updated = {
    ...book,
    updatedAt: new Date().toISOString()
  }
  await writeJsonAtomic(bookFilePath, updated)
  return updated
}

export async function updateBook(storagePath: string, book: Book): Promise<Book> {
  const bookFilePath = getBookFilePath(storagePath, book.seriesId, book.id)
  return withFileLock(bookFilePath, async () => {
    // Always preserve authoritative on-disk chapterOrder; propagate unexpected read errors instead of clobbering.
    let latestOnDisk: Book | undefined
    try {
      latestOnDisk = await getBook(storagePath, book.seriesId, book.id)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') {
        throw error
      }
      latestOnDisk = undefined
    }

    return writeBookUnlocked(storagePath, {
      ...latestOnDisk,
      ...book,
      chapterOrder: latestOnDisk ? latestOnDisk.chapterOrder : book.chapterOrder
    })
  })
}

export async function reorderSeriesBooks(
  storagePath: string,
  seriesId: string,
  bookOrder: string[]
): Promise<void> {
  const seriesFilePath = getSeriesFilePath(storagePath, seriesId)
  await withFileLock(seriesFilePath, async () => {
    const series = await getSeries(storagePath, seriesId)
    await writeSeriesUnlocked(storagePath, { ...series, bookOrder })
  })
}
