import { join } from 'path'
import type { BibleScope } from '@shared/types'

export function getSettingsPath(storagePath: string): string {
  return join(storagePath, 'settings.json')
}

export function getSessionsDir(storagePath: string): string {
  return join(storagePath, 'sessions')
}

export function getSeriesRoot(storagePath: string): string {
  return join(storagePath, 'series')
}

export function getSeriesDir(storagePath: string, seriesId: string): string {
  return join(getSeriesRoot(storagePath), seriesId)
}

export function getSeriesFilePath(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'series.json')
}

export function getSeriesBibleDir(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'bible')
}

export function getBooksDir(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'books')
}

export function getBookDir(storagePath: string, seriesId: string, bookId: string): string {
  return join(getBooksDir(storagePath, seriesId), bookId)
}

export function getBookFilePath(storagePath: string, seriesId: string, bookId: string): string {
  return join(getBookDir(storagePath, seriesId, bookId), 'book.json')
}

export function getBookBibleDir(storagePath: string, seriesId: string, bookId: string): string {
  return join(getBookDir(storagePath, seriesId, bookId), 'bible')
}

export function getChaptersDir(storagePath: string, seriesId: string, bookId: string): string {
  return join(getBookDir(storagePath, seriesId, bookId), 'chapters')
}

export function getChapterFilePath(
  storagePath: string,
  seriesId: string,
  bookId: string,
  chapterId: string
): string {
  return join(getChaptersDir(storagePath, seriesId, bookId), `${chapterId}.json`)
}

export function getBibleEntryPath(
  storagePath: string,
  scope: BibleScope,
  seriesId: string,
  bookId: string | undefined,
  categoryId: string,
  entryId: string
): string {
  if (scope === 'series') {
    return join(getSeriesBibleDir(storagePath, seriesId), categoryId, `${entryId}.json`)
  }

  if (!bookId) {
    throw new Error('Book bible entry path requires a bookId')
  }

  return join(getBookBibleDir(storagePath, seriesId, bookId), `${entryId}.json`)
}
