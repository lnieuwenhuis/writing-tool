import { join, relative, resolve, isAbsolute } from 'node:path'
import type { BibleScope } from '@shared/types'

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]+$/

export function assertSafeId(value: string, label: string): string {
  const trimmed = value?.trim() ?? ''
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    !SAFE_ID_PATTERN.test(trimmed)
  ) {
    throw new Error(`Invalid ${label}: "${value}"`)
  }

  return trimmed
}

export function assertPathWithinRoot(rootPath: string, candidatePath: string): string {
  const resolvedRoot = resolve(rootPath)
  const resolvedCandidate = resolve(candidatePath)
  const rel = relative(resolvedRoot, resolvedCandidate)

  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Path escapes workspace root: ${candidatePath}`)
  }

  return resolvedCandidate
}

export function getSettingsPath(storagePath: string): string {
  return join(storagePath, 'settings.json')
}

export function getSessionsDir(storagePath: string): string {
  return join(storagePath, 'sessions')
}

export function getHistoryRoot(storagePath: string): string {
  return join(storagePath, '.writingtool-history')
}

export function getChapterHistoryDir(storagePath: string, chapterId: string): string {
  const safeChapterId = assertSafeId(chapterId, 'chapterId')
  return assertPathWithinRoot(storagePath, join(getHistoryRoot(storagePath), 'chapters', safeChapterId))
}

export function getChapterSnapshotPath(
  storagePath: string,
  chapterId: string,
  snapshotId: string
): string {
  const safeSnapshotId = assertSafeId(snapshotId, 'snapshotId')
  return assertPathWithinRoot(
    storagePath,
    join(getChapterHistoryDir(storagePath, chapterId), `${safeSnapshotId}.json`)
  )
}

export function getSeriesRoot(storagePath: string): string {
  return join(storagePath, 'series')
}

export function getSeriesDir(storagePath: string, seriesId: string): string {
  const safeSeriesId = assertSafeId(seriesId, 'seriesId')
  return assertPathWithinRoot(storagePath, join(getSeriesRoot(storagePath), safeSeriesId))
}

export function getSeriesFilePath(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'series.json')
}

export function getSeriesBibleDir(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'bible')
}

export function getSeriesBibleCategoryDir(
  storagePath: string,
  seriesId: string,
  categoryId: string
): string {
  const safeCategoryId = assertSafeId(categoryId, 'categoryId')
  return assertPathWithinRoot(storagePath, join(getSeriesBibleDir(storagePath, seriesId), safeCategoryId))
}

export function getBooksDir(storagePath: string, seriesId: string): string {
  return join(getSeriesDir(storagePath, seriesId), 'books')
}

export function getBookDir(storagePath: string, seriesId: string, bookId: string): string {
  const safeBookId = assertSafeId(bookId, 'bookId')
  return assertPathWithinRoot(storagePath, join(getBooksDir(storagePath, seriesId), safeBookId))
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
  const safeChapterId = assertSafeId(chapterId, 'chapterId')
  return assertPathWithinRoot(
    storagePath,
    join(getChaptersDir(storagePath, seriesId, bookId), `${safeChapterId}.json`)
  )
}

export function getBibleEntryPath(
  storagePath: string,
  scope: BibleScope,
  seriesId: string,
  bookId: string | undefined,
  categoryId: string,
  entryId: string
): string {
  const safeEntryId = assertSafeId(entryId, 'entryId')
  if (scope === 'series') {
    return assertPathWithinRoot(
      storagePath,
      join(getSeriesBibleCategoryDir(storagePath, seriesId, categoryId), `${safeEntryId}.json`)
    )
  }

  if (!bookId) {
    throw new Error('Book bible entry path requires a bookId')
  }

  return assertPathWithinRoot(
    storagePath,
    join(getBookBibleDir(storagePath, seriesId, bookId), `${safeEntryId}.json`)
  )
}
