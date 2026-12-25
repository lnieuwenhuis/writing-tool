export type BookExportFormat = 'docx' | 'epub' | 'pdf'

export type PdfPageSize = 'A4' | 'Letter' | 'A5'

export interface BookExportRequest {
  seriesId: string
  bookId: string
  format: BookExportFormat
  outputPath?: string
  chapterIds?: string[]
  author?: string
  subtitle?: string
  includeTitlePage?: boolean
  includeChapterNumbers?: boolean
  includeSceneDividers?: boolean
  pageSize?: PdfPageSize
}

export interface BookExportResult {
  canceled: boolean
  outputPath?: string
  bytesWritten?: number
  chapterCount?: number
  wordCount?: number
}
