import { extname, isAbsolute } from 'node:path'
import type {
  AppSettings,
  BibleEntry,
  BibleScope,
  Book,
  BookExportFormat,
  BookExportRequest,
  BookReplaceRequest,
  BookSearchRequest,
  Chapter,
  ChapterSaveInput,
  ChapterStatus,
  PdfPageSize,
  Series,
  SetupStorageInput,
  ThemeMode
} from '@shared/types'
import { assertSafeId } from '../storage/path-utils'

const MAX_SHORT_TEXT_LEN = 500
const MAX_LONG_TEXT_LEN = 200_000
const MAX_PATH_LEN = 4096
const MAX_ORDER_ITEMS = 5000

const VALID_THEMES = new Set<ThemeMode>(['light', 'dark', 'system'])
const VALID_CHAPTER_STATUSES = new Set<ChapterStatus>(['planned', 'scenes', 'written', 'revised'])
const VALID_BIBLE_SCOPES = new Set<BibleScope>(['series', 'book'])
const VALID_EXPORT_FORMATS = new Set<BookExportFormat>(['docx', 'epub', 'pdf'])
const VALID_PDF_PAGE_SIZES = new Set<PdfPageSize>(['A4', 'Letter', 'A5'])

export function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object`)
  }
  return value as Record<string, unknown>
}

export function assertNonEmptyString(
  value: unknown,
  label: string,
  maxLength = MAX_SHORT_TEXT_LEN
): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`)
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error(`${label} cannot be empty`)
  }
  if (trimmed.length > maxLength) {
    throw new Error(`${label} exceeds maximum length (${maxLength})`)
  }
  if (trimmed.includes('\0')) {
    throw new Error(`${label} contains invalid NUL character`)
  }
  return value
}

export function assertOptionalString(
  value: unknown,
  label: string,
  maxLength = MAX_LONG_TEXT_LEN
): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`)
  }
  if (value.length > maxLength) {
    throw new Error(`${label} exceeds maximum length (${maxLength})`)
  }
  if (value.includes('\0')) {
    throw new Error(`${label} contains invalid NUL character`)
  }
  return value
}

export function assertAbsolutePathArg(value: unknown, label: string): string {
  const pathStr = assertNonEmptyString(value, label, MAX_PATH_LEN).trim()
  if (!isAbsolute(pathStr)) {
    throw new Error(`${label} must be an absolute path`)
  }
  return pathStr
}

export function assertFiniteNumber(
  value: unknown,
  label: string,
  options: { min?: number; max?: number } = {}
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`)
  }
  if (options.min !== undefined && value < options.min) {
    throw new Error(`${label} must be at least ${options.min}`)
  }
  if (options.max !== undefined && value > options.max) {
    throw new Error(`${label} must be at most ${options.max}`)
  }
  return value
}

export function assertOptionalFiniteNumber(
  value: unknown,
  label: string,
  options: { min?: number; max?: number } = {}
): number | undefined {
  if (value === undefined) {
    return undefined
  }
  return assertFiniteNumber(value, label, options)
}

export function assertBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${label} must be a boolean`)
  }
  return value
}

export function assertSafeIdArg(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`)
  }
  return assertSafeId(value, label)
}

export function assertSafeIdArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`)
  }
  if (value.length > MAX_ORDER_ITEMS) {
    throw new Error(`${label} exceeds maximum length (${MAX_ORDER_ITEMS})`)
  }
  return value.map((item, idx) => assertSafeIdArg(item, `${label}[${idx}]`))
}

export function validateSetupStorageInput(input: unknown): SetupStorageInput {
  const obj = assertPlainObject(input, 'SetupStorageInput')
  const storagePath = assertAbsolutePathArg(obj.storagePath, 'storagePath')
  const manualStoragePath =
    obj.manualStoragePath === undefined
      ? undefined
      : assertBoolean(obj.manualStoragePath, 'manualStoragePath')
  return { storagePath, manualStoragePath }
}

export function validateAppSettingsInput(input: unknown): AppSettings {
  const obj = assertPlainObject(input, 'AppSettings')
  const storagePath = assertAbsolutePathArg(obj.storagePath, 'storagePath')
  if (typeof obj.theme !== 'string' || !VALID_THEMES.has(obj.theme as ThemeMode)) {
    throw new Error(`Invalid theme: ${String(obj.theme)}`)
  }

  assertFiniteNumber(obj.fontSize, 'fontSize', { min: 8, max: 72 })
  assertNonEmptyString(obj.fontFamily, 'fontFamily', 300)
  assertFiniteNumber(obj.autoSaveIntervalMs, 'autoSaveIntervalMs', { min: 500, max: 300_000 })
  assertFiniteNumber(obj.dailyWordCountGoal, 'dailyWordCountGoal', { min: 0, max: 1_000_000 })
  assertBoolean(obj.showRightPanel, 'showRightPanel')
  assertFiniteNumber(obj.rightPanelWidthPx, 'rightPanelWidthPx', { min: 150, max: 2000 })
  assertFiniteNumber(obj.leftSidebarWidthPx, 'leftSidebarWidthPx', { min: 150, max: 2000 })
  assertBoolean(obj.focusModeEnabled, 'focusModeEnabled')
  assertBoolean(obj.hasCompletedSetup, 'hasCompletedSetup')

  if (obj.googleAuth !== undefined) {
    const auth = assertPlainObject(obj.googleAuth, 'googleAuth')
    assertBoolean(auth.connected, 'googleAuth.connected')
    assertOptionalString(auth.email, 'googleAuth.email', 320)
    assertOptionalString(auth.clientId, 'googleAuth.clientId', 512)
    assertOptionalString(auth.clientSecret, 'googleAuth.clientSecret', 512)
  }

  return { ...(obj as unknown as AppSettings), storagePath }
}

export function validateSeriesInput(input: unknown): Series {
  const obj = assertPlainObject(input, 'Series')
  assertSafeIdArg(obj.id, 'series.id')
  assertNonEmptyString(obj.name, 'series.name', MAX_SHORT_TEXT_LEN)
  assertOptionalString(obj.description, 'series.description', MAX_LONG_TEXT_LEN)
  assertSafeIdArray(obj.bookOrder, 'series.bookOrder')
  return obj as unknown as Series
}

export function validateBookCreateInput(input: unknown): {
  seriesId: string
  title: string
  description?: string
  wordCountGoal?: number
} {
  const obj = assertPlainObject(input, 'BookCreateInput')
  return {
    seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
    title: assertNonEmptyString(obj.title, 'title', MAX_SHORT_TEXT_LEN),
    description: assertOptionalString(obj.description, 'description', MAX_LONG_TEXT_LEN),
    wordCountGoal: assertOptionalFiniteNumber(obj.wordCountGoal, 'wordCountGoal', {
      min: 0,
      max: 10_000_000
    })
  }
}

export function validateBookInput(input: unknown): Book {
  const obj = assertPlainObject(input, 'Book')
  assertSafeIdArg(obj.id, 'book.id')
  assertSafeIdArg(obj.seriesId, 'book.seriesId')
  assertNonEmptyString(obj.title, 'book.title', MAX_SHORT_TEXT_LEN)
  assertOptionalString(obj.description, 'book.description', MAX_LONG_TEXT_LEN)
  assertOptionalFiniteNumber(obj.wordCountGoal, 'book.wordCountGoal', { min: 0, max: 10_000_000 })
  assertSafeIdArray(obj.chapterOrder, 'book.chapterOrder')
  return obj as unknown as Book
}

export function validateBookSearchRequest(input: unknown): BookSearchRequest {
  const obj = assertPlainObject(input, 'BookSearchRequest')
  return {
    seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
    bookId: assertSafeIdArg(obj.bookId, 'bookId'),
    query: assertNonEmptyString(obj.query, 'query', 1000),
    caseSensitive:
      obj.caseSensitive === undefined ? undefined : assertBoolean(obj.caseSensitive, 'caseSensitive'),
    wholeWord: obj.wholeWord === undefined ? undefined : assertBoolean(obj.wholeWord, 'wholeWord'),
    includeBible:
      obj.includeBible === undefined ? undefined : assertBoolean(obj.includeBible, 'includeBible')
  }
}

export function validateBookReplaceRequest(input: unknown): BookReplaceRequest {
  const base = validateBookSearchRequest(input)
  const obj = assertPlainObject(input, 'BookReplaceRequest')
  if (typeof obj.replacement !== 'string' || obj.replacement.length > 5000 || obj.replacement.includes('\0')) {
    throw new Error('replacement must be a valid string')
  }
  const chapterIds =
    obj.chapterIds === undefined ? undefined : assertSafeIdArray(obj.chapterIds, 'chapterIds')
  return {
    ...base,
    replacement: obj.replacement,
    chapterIds
  }
}

export function validateExportFormat(value: unknown): BookExportFormat {
  if (typeof value !== 'string' || !VALID_EXPORT_FORMATS.has(value as BookExportFormat)) {
    throw new Error(`Unsupported export format: ${String(value)}`)
  }
  return value as BookExportFormat
}

export function validateBookExportRequest(input: unknown): BookExportRequest {
  const obj = assertPlainObject(input, 'BookExportRequest')
  const format = validateExportFormat(obj.format)
  let outputPath: string | undefined
  if (obj.outputPath !== undefined) {
    outputPath = assertAbsolutePathArg(obj.outputPath, 'outputPath')
    const ext = extname(outputPath).toLowerCase()
    if (ext !== `.${format}`) {
      throw new Error(`Export outputPath must end with .${format}`)
    }
  }

  let pageSize: PdfPageSize | undefined
  if (obj.pageSize !== undefined) {
    if (typeof obj.pageSize !== 'string' || !VALID_PDF_PAGE_SIZES.has(obj.pageSize as PdfPageSize)) {
      throw new Error(`Invalid pageSize: ${String(obj.pageSize)}`)
    }
    pageSize = obj.pageSize as PdfPageSize
  }

  const chapterIds =
    obj.chapterIds === undefined ? undefined : assertSafeIdArray(obj.chapterIds, 'chapterIds')

  return {
    seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
    bookId: assertSafeIdArg(obj.bookId, 'bookId'),
    format,
    outputPath,
    chapterIds,
    author: assertOptionalString(obj.author, 'author', MAX_SHORT_TEXT_LEN),
    subtitle: assertOptionalString(obj.subtitle, 'subtitle', MAX_SHORT_TEXT_LEN),
    includeTitlePage:
      obj.includeTitlePage === undefined
        ? undefined
        : assertBoolean(obj.includeTitlePage, 'includeTitlePage'),
    includeChapterNumbers:
      obj.includeChapterNumbers === undefined
        ? undefined
        : assertBoolean(obj.includeChapterNumbers, 'includeChapterNumbers'),
    includeSceneDividers:
      obj.includeSceneDividers === undefined
        ? undefined
        : assertBoolean(obj.includeSceneDividers, 'includeSceneDividers'),
    pageSize
  }
}

export function validateChapterInput(input: unknown, label = 'Chapter'): Chapter {
  const obj = assertPlainObject(input, label)
  assertSafeIdArg(obj.id, `${label}.id`)
  assertSafeIdArg(obj.bookId, `${label}.bookId`)
  assertSafeIdArg(obj.seriesId, `${label}.seriesId`)
  // Allow temporarily empty chapter titles while the writer is editing so autosave never fails.
  if (typeof obj.title !== 'string' || obj.title.length > MAX_SHORT_TEXT_LEN || obj.title.includes('\0')) {
    throw new Error(`${label}.title must be a valid string`)
  }
  if (typeof obj.status !== 'string' || !VALID_CHAPTER_STATUSES.has(obj.status as ChapterStatus)) {
    throw new Error(`Invalid chapter status: ${String(obj.status)}`)
  }
  assertOptionalString(obj.notes, `${label}.notes`, MAX_LONG_TEXT_LEN)
  assertOptionalFiniteNumber(obj.wordCountGoal, `${label}.wordCountGoal`, {
    min: 0,
    max: 1_000_000
  })
  assertPlainObject(obj.content, `${label}.content`)
  return obj as unknown as Chapter
}

export function validateChapterStatus(value: unknown): ChapterStatus {
  if (typeof value !== 'string' || !VALID_CHAPTER_STATUSES.has(value as ChapterStatus)) {
    throw new Error(`Invalid chapter status: ${String(value)}`)
  }
  return value as ChapterStatus
}

export function validateChapterSaveInput(input: unknown): ChapterSaveInput {
  const obj = assertPlainObject(input, 'ChapterSaveInput')
  return {
    chapter: validateChapterInput(obj.chapter, 'chapter'),
    expectedRevision: assertOptionalFiniteNumber(obj.expectedRevision, 'expectedRevision', { min: 0 }),
    expectedUpdatedAt: assertOptionalString(obj.expectedUpdatedAt, 'expectedUpdatedAt', 100),
    expectedContentHash: assertOptionalString(obj.expectedContentHash, 'expectedContentHash', 128),
    force: obj.force === undefined ? undefined : assertBoolean(obj.force, 'force'),
    skipRemoteExport:
      obj.skipRemoteExport === undefined
        ? undefined
        : assertBoolean(obj.skipRemoteExport, 'skipRemoteExport')
  }
}

export function validateBibleScope(value: unknown): BibleScope {
  if (typeof value !== 'string' || !VALID_BIBLE_SCOPES.has(value as BibleScope)) {
    throw new Error(`Invalid bible scope: ${String(value)}`)
  }
  return value as BibleScope
}

export function validateBibleEntryInput(input: unknown): BibleEntry {
  const obj = assertPlainObject(input, 'BibleEntry')
  const scope = validateBibleScope(obj.scope)
  assertSafeIdArg(obj.seriesId, 'entry.seriesId')
  if (scope === 'book') {
    assertSafeIdArg(obj.bookId, 'entry.bookId')
  } else if (obj.bookId !== undefined) {
    assertSafeIdArg(obj.bookId, 'entry.bookId')
  }
  assertSafeIdArg(obj.categoryId, 'entry.categoryId')
  if (obj.id !== undefined && obj.id !== '') {
    assertSafeIdArg(obj.id, 'entry.id')
  }
  assertNonEmptyString(obj.name, 'entry.name', MAX_SHORT_TEXT_LEN)
  assertOptionalString(obj.summary, 'entry.summary', MAX_LONG_TEXT_LEN)
  if (!Array.isArray(obj.tags) || !obj.tags.every((tag) => typeof tag === 'string' && tag.length <= 200)) {
    throw new Error('entry.tags must be an array of strings')
  }
  if (!Array.isArray(obj.fields)) {
    throw new Error('entry.fields must be an array')
  }
  return obj as unknown as BibleEntry
}

export function validateGoogleConnectInput(input: unknown): {
  clientId: string
  clientSecret?: string
} {
  const obj = assertPlainObject(input, 'GoogleConnectInput')
  const clientId = assertNonEmptyString(obj.clientId, 'clientId', 512).trim()
  const clientSecret = assertOptionalString(obj.clientSecret, 'clientSecret', 512)?.trim() || undefined
  return { clientId, clientSecret }
}
