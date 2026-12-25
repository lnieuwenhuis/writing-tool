import { promises as fs } from 'fs'
import { basename, dirname, extname, join } from 'path'
import type { BibleEntry, Book, Chapter, ChapterStatus, Series } from '@shared/types'
import { createBook, getBook, listBooks } from './book-storage'
import { listBibleEntries, saveBibleEntry } from './bible-storage'
import {
  createChapter,
  getChapter,
  listChapterSummaries,
  listChapters,
  reorderChapters,
  updateChapter
} from './chapter-storage'
import { createSeries, listSeries } from './series-storage'
import { fileExists, listSubdirectories, readExternalJson } from './storage-engine'

const RESERVED_DIR_NAMES = new Set(['WritingTool', 'series', 'sessions'])
const SUPPORTED_CHAPTER_FILE_EXTENSIONS = new Set(['.gdoc', '.docx', '.doc', '.md', '.txt', '.rtf'])
const IMPORTED_TAG = 'imported'
const GOOGLE_DOC_TAG = 'google-doc'

export async function seedWorkspaceFromFolderStructure(storagePath: string): Promise<void> {
  const scanRoot = await resolveLibraryScanRoot(storagePath)
  if (!scanRoot) {
    return
  }

  const seriesDirs = (await listSubdirectories(scanRoot))
    .filter((entry) => !entry.startsWith('.') && !RESERVED_DIR_NAMES.has(entry))
    .sort((left, right) => left.localeCompare(right))

  if (seriesDirs.length === 0) {
    return
  }

  const existingSeries = await listSeries(storagePath)
  const seriesByName = new Map(existingSeries.map((series) => [normalizeKey(series.name), series]))

  for (const seriesDirName of seriesDirs) {
    const seriesKey = normalizeKey(seriesDirName)
    const createdSeries =
      seriesByName.get(seriesKey) ??
      (await createSeries(storagePath, {
        name: seriesDirName
      }))
    seriesByName.set(seriesKey, createdSeries)

    const seriesFolderPath = join(scanRoot, seriesDirName)
    await syncSeriesBible(storagePath, createdSeries, seriesFolderPath)

    const childDirs = await listSubdirectories(seriesFolderPath)
    const bookDirs = childDirs
      .filter((entry) => !entry.startsWith('.'))
      .filter(looksLikeBookFolder)
      .sort((left, right) => left.localeCompare(right))
    const existingBooks = await listBooks(storagePath, createdSeries.id)
    const booksByTitle = new Map(existingBooks.map((book) => [normalizeKey(book.title), book]))

    for (const bookDirName of bookDirs) {
      const bookKey = normalizeKey(bookDirName)
      let book =
        booksByTitle.get(bookKey) ??
        (await createBook(storagePath, {
          seriesId: createdSeries.id,
          title: bookDirName
        }))
      booksByTitle.set(bookKey, book)

      const bookFolderPath = join(seriesFolderPath, bookDirName)
      await syncBookBible(storagePath, createdSeries, book, bookFolderPath)
      book = await syncChapters(storagePath, createdSeries, book, bookFolderPath)
      booksByTitle.set(bookKey, book)
    }

    // If a series has no obvious nested book folders but does have chapter/material folders,
    // create a single placeholder book so the imported series is usable immediately.
    if (bookDirs.length === 0 && childDirs.some(looksLikeChapterContainer)) {
      const existingImportedBook = booksByTitle.get(normalizeKey('Imported Book'))
      let book =
        existingImportedBook ??
        (await createBook(storagePath, {
          seriesId: createdSeries.id,
          title: 'Imported Book'
        }))
      book = await syncChapters(storagePath, createdSeries, book, seriesFolderPath)
      booksByTitle.set(normalizeKey(book.title), book)
    }
  }
}

async function resolveLibraryScanRoot(storagePath: string): Promise<string | undefined> {
  if (basename(storagePath) === 'WritingTool') {
    const parentPath = dirname(storagePath)
    if (await fileExists(parentPath)) {
      return parentPath
    }
  }

  if (await fileExists(storagePath)) {
    return storagePath
  }

  return undefined
}

function looksLikeBookFolder(folderName: string): boolean {
  return /^(book|volume|vol)\b/i.test(folderName.trim())
}

function looksLikeChapterContainer(folderName: string): boolean {
  return /^(chapters?|drafts?)\b/i.test(folderName.trim())
}

async function syncSeriesBible(storagePath: string, series: Series, seriesFolderPath: string): Promise<void> {
  const files = await listFiles(seriesFolderPath)
  const seriesBibleFile = files.find((file) => looksLikeSeriesBibleFile(file.name))
  if (!seriesBibleFile) {
    return
  }

  const existingEntries = await listBibleEntries({
    storagePath,
    scope: 'series',
    seriesId: series.id
  })
  const existingEntry = existingEntries.find((entry) => normalizeKey(entry.name) === normalizeKey(stripExtension(seriesBibleFile.name)))
  if (existingEntry) {
    return
  }

  const isGoogleDoc = extname(seriesBibleFile.name).toLowerCase() === '.gdoc'
  await saveBibleEntry(storagePath, {
    id: '',
    categoryId: 'world',
    scope: 'series',
    seriesId: series.id,
    name: stripExtension(seriesBibleFile.name),
    tags: isGoogleDoc ? [IMPORTED_TAG, GOOGLE_DOC_TAG] : [IMPORTED_TAG],
    fields: await buildImportedDocFields(seriesBibleFile.path),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })
}

async function syncBookBible(
  storagePath: string,
  series: Series,
  book: Book,
  bookFolderPath: string
): Promise<void> {
  const files = await listFiles(bookFolderPath)
  const bookBibleFile = files.find((file) => looksLikeBookBibleFile(file.name))
  if (!bookBibleFile) {
    return
  }

  const existingEntries = await listBibleEntries({
    storagePath,
    scope: 'book',
    seriesId: series.id,
    bookId: book.id
  })
  const existingEntry = existingEntries.find((entry) => normalizeKey(entry.name) === normalizeKey(stripExtension(bookBibleFile.name)))
  if (existingEntry) {
    return
  }

  const isGoogleDoc = extname(bookBibleFile.name).toLowerCase() === '.gdoc'
  await saveBibleEntry(storagePath, {
    id: '',
    categoryId: 'arcs',
    scope: 'book',
    seriesId: series.id,
    bookId: book.id,
    name: stripExtension(bookBibleFile.name),
    tags: isGoogleDoc ? [IMPORTED_TAG, GOOGLE_DOC_TAG] : [IMPORTED_TAG],
    fields: await buildImportedDocFields(bookBibleFile.path),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })
}

async function syncChapters(
  storagePath: string,
  series: Series,
  book: Book,
  bookFolderPath: string
): Promise<Book> {
  const childDirs = await listSubdirectories(bookFolderPath)
  const chapterContainerNames = childDirs.filter((entry) => !entry.startsWith('.')).filter(looksLikeChapterContainer)
  const chapterSources = (
    await Promise.all(
      chapterContainerNames.map(async (containerName) => {
        const containerPath = join(bookFolderPath, containerName)
        const files = await listFiles(containerPath)
        return files
          .filter((file) => !file.name.startsWith('.'))
          .filter((file) => SUPPORTED_CHAPTER_FILE_EXTENSIONS.has(extname(file.name).toLowerCase()))
          .map((file, index) => parseChapterSource(file.path, index))
      })
    )
  )
    .flat()
    .sort((left, right) => left.sortOrder - right.sortOrder || left.title.localeCompare(right.title))

  if (chapterSources.length === 0) {
    return book
  }

  let existingChapters = await listChapters(storagePath, series.id, book.id)

  for (const source of chapterSources) {
    const exactMatch = existingChapters.find((chapter) => normalizeKey(chapter.title) === normalizeKey(source.title))
    if (exactMatch) {
      continue
    }

    const placeholderMatch = existingChapters.find((chapter) => isPlaceholderForImportedChapter(chapter, source))

    if (placeholderMatch) {
      const updatedSummary = await updateChapter(storagePath, {
        ...placeholderMatch,
        title: source.title,
        status: source.status,
        sortOrder: source.sortOrder,
        notes: source.notes
      })
      const refreshed = await getChapter(storagePath, series.id, book.id, updatedSummary.id)
      existingChapters = existingChapters.map((chapter) => (chapter.id === refreshed.id ? refreshed : chapter))
      continue
    }

    const createdSummary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: source.title
    })
    const createdChapter = await getChapter(storagePath, series.id, book.id, createdSummary.id)
    await updateChapter(storagePath, {
      ...createdChapter,
      status: source.status,
      sortOrder: source.sortOrder,
      notes: source.notes
    })
    existingChapters = await listChapters(storagePath, series.id, book.id)
  }

  const summaries = await listChapterSummaries(storagePath, series.id, book.id)
  const summaryIdSet = new Set(summaries.map((chapter) => chapter.id))
  const existingOrder = book.chapterOrder.filter((id) => summaryIdSet.has(id))
  const existingOrderSet = new Set(existingOrder)

  // Preserve the user's manual chapter order for established chapters; only append newly discovered chapters.
  const newlyDiscoveredIds = summaries
    .filter((chapter) => !existingOrderSet.has(chapter.id))
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map((chapter) => chapter.id)

  const mergedOrder = [...existingOrder, ...newlyDiscoveredIds]

  if (!sameOrderedValues(book.chapterOrder, mergedOrder)) {
    await reorderChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterOrder: mergedOrder
    })
    return getBook(storagePath, series.id, book.id)
  }

  return book
}

async function listFiles(dirPath: string): Promise<Array<{ name: string; path: string }>> {
  if (!(await fileExists(dirPath))) {
    return []
  }

  const entries = await fs.readdir(dirPath, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => ({
      name: entry.name,
      path: join(dirPath, entry.name)
    }))
}

async function buildImportedDocFields(filePath: string): Promise<BibleEntry['fields']> {
  const docPointer = await readGoogleDocPointer(filePath)

  return [
    {
      id: 'source-path',
      label: 'Source File',
      type: 'text',
      value: filePath
    },
    ...(docPointer.docUrl
      ? [
          {
            id: 'source-doc',
            label: 'Google Doc URL',
            type: 'text' as const,
            value: docPointer.docUrl
          }
        ]
      : []),
    {
      id: 'import-note',
      label: 'Import Note',
      type: 'text',
      value: 'Imported as a pointer to an existing source document. Use Settings > Google Docs to pull prose and parse structured bible entries.'
    }
  ]
}

async function readGoogleDocPointer(filePath: string): Promise<{
  docId?: string
  docUrl?: string
}> {
  if (extname(filePath).toLowerCase() !== '.gdoc') {
    return {}
  }

  try {
    const pointer = await readExternalJson<{
      doc_id?: string
      resource_key?: string
    }>(filePath)

    if (!pointer.doc_id) {
      return {}
    }

    const resourceKeySuffix = pointer.resource_key
      ? `?resourcekey=${encodeURIComponent(pointer.resource_key)}`
      : ''
    return {
      docId: pointer.doc_id,
      docUrl: `https://docs.google.com/document/d/${pointer.doc_id}/edit${resourceKeySuffix}`
    }
  } catch {
    return {}
  }
}

function parseChapterSource(
  filePath: string,
  fallbackIndex: number
): {
  title: string
  status: ChapterStatus
  sortOrder: number
  notes: string
} {
  const fileName = basename(filePath)
  const baseName = stripExtension(fileName)
  const statusMatch = baseName.match(/\s+\(([^)]+)\)$/)
  const rawTitle = statusMatch ? baseName.replace(/\s+\([^)]+\)$/, '') : baseName
  const status = parseChapterStatus(statusMatch?.[1])
  const chapterNumber = parseChapterNumber(rawTitle)

  return {
    title: rawTitle,
    status,
    sortOrder: chapterNumber ?? fallbackIndex,
    notes: buildImportedChapterNotes(filePath)
  }
}

function buildImportedChapterNotes(filePath: string): string {
  const fileName = basename(filePath)
  const extension = extname(filePath).toLowerCase()

  return extension === '.gdoc'
    ? `Imported source: ${fileName}\nPath: ${filePath}\n[google-import-pending]`
    : `Imported source file\nPath: ${filePath}`
}

function parseChapterNumber(title: string): number | undefined {
  const match = title.match(/^chapter\s+(\d+)/i)
  if (!match) {
    return undefined
  }

  const parsed = Number(match[1])
  return Number.isFinite(parsed) ? parsed : undefined
}

function parseChapterStatus(rawStatus?: string): ChapterStatus {
  const normalized = normalizeKey(rawStatus ?? '')
  if (normalized.includes('scene')) {
    return 'scenes'
  }
  if (normalized.includes('written') || normalized.includes('draft')) {
    return 'written'
  }
  if (normalized.includes('revis')) {
    return 'revised'
  }
  if (normalized.includes('plan')) {
    return 'planned'
  }

  return rawStatus ? 'planned' : 'written'
}

function isPlaceholderForImportedChapter(
  chapter: Chapter,
  source: {
    title: string
  }
): boolean {
  if (chapter.wordCount > 0 || (chapter.notes && chapter.notes.trim()) || chapter.sceneBeats.length > 0) {
    return false
  }

  const existingNumber = parseChapterNumber(chapter.title)
  const sourceNumber = parseChapterNumber(source.title)
  if (existingNumber === undefined || sourceNumber === undefined) {
    return false
  }

  const isGenericPlaceholder = normalizeKey(chapter.title) === normalizeKey(`Chapter ${existingNumber}`)
  return isGenericPlaceholder && existingNumber === sourceNumber
}

function looksLikeSeriesBibleFile(fileName: string): boolean {
  return normalizeKey(stripExtension(fileName)).includes('series bible')
}

function looksLikeBookBibleFile(fileName: string): boolean {
  return normalizeKey(stripExtension(fileName)).includes('book bible')
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '')
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function sameOrderedValues(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }

  return left.every((value, index) => value === right[index])
}
