import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import { dialog } from 'electron'
import type { BookExportFormat, BookExportRequest, BookExportResult } from '@shared/types'
import { getBook } from '../storage/book-storage'
import { listChapters } from '../storage/chapter-storage'
import { ensureDir } from '../storage/storage-engine'
import { buildDocxBuffer } from './docx-exporter'
import { buildEpubBuffer } from './epub-exporter'
import { buildPdfBuffer } from './pdf-exporter'

const FORMAT_FILTERS: Record<BookExportFormat, { name: string; extensions: string[] }> = {
  docx: { name: 'Word Document (.docx)', extensions: ['docx'] },
  epub: { name: 'EPUB E-Book (.epub)', extensions: ['epub'] },
  pdf: { name: 'PDF Document (.pdf)', extensions: ['pdf'] }
}

export async function pickExportOutputPath(input: {
  defaultFileName: string
  format: BookExportFormat
}): Promise<string | null> {
  const filter = FORMAT_FILTERS[input.format]
  const safeBase = sanitizeFilename(input.defaultFileName) || 'manuscript'
  const defaultPath = safeBase.endsWith(`.${input.format}`) ? safeBase : `${safeBase}.${input.format}`

  const result = await dialog.showSaveDialog({
    title: `Export Book as ${input.format.toUpperCase()}`,
    defaultPath,
    filters: [filter]
  })

  if (result.canceled || !result.filePath) {
    return null
  }

  return result.filePath
}

export async function exportBookToFile(
  storagePath: string,
  request: BookExportRequest
): Promise<BookExportResult> {
  const book = await getBook(storagePath, request.seriesId, request.bookId)
  const allChapters = await listChapters(storagePath, request.seriesId, request.bookId)

  const selectedIds = request.chapterIds ? new Set(request.chapterIds) : undefined
  const chapters = selectedIds
    ? allChapters.filter((chapter) => selectedIds.has(chapter.id))
    : allChapters

  const outputPath =
    request.outputPath?.trim() ||
    (await pickExportOutputPath({
      defaultFileName: book.title,
      format: request.format
    }))

  if (!outputPath) {
    return { canceled: true }
  }

  const exportOptions = {
    book,
    chapters,
    author: request.author,
    subtitle: request.subtitle,
    includeTitlePage: request.includeTitlePage,
    includeChapterNumbers: request.includeChapterNumbers,
    includeSceneDividers: request.includeSceneDividers,
    pageSize: request.pageSize
  }

  let buffer: Buffer
  if (request.format === 'docx') {
    buffer = buildDocxBuffer(exportOptions)
  } else if (request.format === 'epub') {
    buffer = buildEpubBuffer(exportOptions)
  } else {
    buffer = await buildPdfBuffer(exportOptions)
  }

  await writeBufferAtomic(outputPath, buffer)
  const wordCount = chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0)

  return {
    canceled: false,
    outputPath,
    bytesWritten: buffer.length,
    chapterCount: chapters.length,
    wordCount
  }
}

async function writeBufferAtomic(filePath: string, buffer: Buffer): Promise<void> {
  const parentDir = dirname(filePath)
  await ensureDir(parentDir)
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`

  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(tempPath, 'wx', 0o600)
    await handle.writeFile(buffer)
    await handle.sync()
    await handle.close()
    handle = undefined
    await fs.rename(tempPath, filePath)
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined)
    }
    await fs.unlink(tempPath).catch(() => undefined)
    throw error
  }
}

function sanitizeFilename(raw: string): string {
  return raw
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 80)
}
