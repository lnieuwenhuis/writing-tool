import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Download, FileText } from 'lucide-react'
import type { BookExportFormat, PdfPageSize } from '@shared/types'
import { useAppStore } from '@renderer/stores/use-app-store'
import { Button, EmptyState, Input, Modal, Select } from '../common/ui'

export function ExportBookModal(): JSX.Element | null {
  const open = useAppStore((state) => state.exportModalOpen)
  const setOpen = useAppStore((state) => state.setExportModalOpen)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const books = useAppStore((state) => state.books)
  const chapters = useAppStore((state) => state.chapters)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)

  const activeBook = books.find((book) => book.id === selectedBookId)
  const bookChapters = useMemo(
    () => chapters.filter((chapter) => chapter.bookId === selectedBookId),
    [chapters, selectedBookId]
  )

  const [format, setFormat] = useState<BookExportFormat>('docx')
  const [author, setAuthor] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [includeTitlePage, setIncludeTitlePage] = useState(true)
  const [includeChapterNumbers, setIncludeChapterNumbers] = useState(false)
  const [includeSceneDividers, setIncludeSceneDividers] = useState(true)
  const [pageSize, setPageSize] = useState<PdfPageSize>('A4')
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | undefined>()
  const [exportSuccess, setExportSuccess] = useState<string | undefined>()

  useEffect(() => {
    if (open) {
      setSubtitle(activeBook?.subtitle ?? '')
      setSelectedChapterIds(bookChapters.map((chapter) => chapter.id))
      setExportError(undefined)
      setExportSuccess(undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedBookId])

  const toggleChapter = (chapterId: string): void => {
    setSelectedChapterIds((current) =>
      current.includes(chapterId)
        ? current.filter((id) => id !== chapterId)
        : [...current, chapterId]
    )
  }

  const handleExport = async (): Promise<void> => {
    if (!selectedSeriesId || !selectedBookId || selectedChapterIds.length === 0) {
      return
    }

    setExporting(true)
    setExportError(undefined)
    setExportSuccess(undefined)

    try {
      const saved = await saveCurrentChapter()
      if (!saved) {
        setExportError('Resolve or save your active chapter before exporting.')
        return
      }

      const result = await window.api.books.export({
        seriesId: selectedSeriesId,
        bookId: selectedBookId,
        format,
        chapterIds: selectedChapterIds,
        author: author.trim() || undefined,
        subtitle: subtitle.trim(),
        includeTitlePage,
        includeChapterNumbers,
        includeSceneDividers,
        pageSize
      })

      if (result.canceled) {
        return
      }

      const kb = Math.max(1, Math.round((result.bytesWritten ?? 0) / 1024))
      setExportSuccess(
        `Exported ${result.chapterCount ?? 0} chapter(s) (${(result.wordCount ?? 0).toLocaleString()} words, ${kb} KB) to ${result.outputPath}`
      )
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={activeBook ? `Export "${activeBook.title}"` : 'Export Book'}
      description="Compile your manuscript into publication-ready DOCX, EPUB 3, or PDF."
      maxWidthClass="max-w-2xl"
      footer={
        activeBook ? (
          <div className="flex justify-end gap-3">
            <Button variant="ghost" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={exporting || selectedChapterIds.length === 0}
              onClick={() => void handleExport()}
            >
              <Download className="mr-2 h-4 w-4" />
              {exporting ? 'Exporting...' : `Export ${format.toUpperCase()}`}
            </Button>
          </div>
        ) : undefined
      }
    >
      {!activeBook ? (
        <EmptyState
          title="Select a book first"
          description="Choose a book in the left sidebar to export chapters."
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="export-format" className="mb-1.5 block text-sm font-medium text-text">
                Format
              </label>
              <Select
                id="export-format"
                value={format}
                onChange={(event) => setFormat(event.target.value as BookExportFormat)}
              >
                <option value="docx">Word Document (.docx)</option>
                <option value="epub">EPUB 3 E-Book (.epub)</option>
                <option value="pdf">PDF Manuscript (.pdf)</option>
              </Select>
            </div>

            {format === 'pdf' ? (
              <div>
                <label
                  htmlFor="export-page-size"
                  className="mb-1.5 block text-sm font-medium text-text"
                >
                  Page Size
                </label>
                <Select
                  id="export-page-size"
                  value={pageSize}
                  onChange={(event) => setPageSize(event.target.value as PdfPageSize)}
                >
                  <option value="A4">A4</option>
                  <option value="Letter">US Letter</option>
                  <option value="A5">A5 (Trade Book)</option>
                </Select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="export-author"
                  className="mb-1.5 block text-sm font-medium text-text"
                >
                  Author Name
                </label>
                <Input
                  id="export-author"
                  value={author}
                  onChange={(event) => setAuthor(event.target.value)}
                  placeholder="Optional pen name or author"
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {format === 'pdf' ? (
              <div>
                <label
                  htmlFor="export-author-pdf"
                  className="mb-1.5 block text-sm font-medium text-text"
                >
                  Author Name
                </label>
                <Input
                  id="export-author-pdf"
                  value={author}
                  onChange={(event) => setAuthor(event.target.value)}
                  placeholder="Optional pen name or author"
                />
              </div>
            ) : null}
            <div className={format === 'pdf' ? '' : 'md:col-span-2'}>
              <label
                htmlFor="export-subtitle"
                className="mb-1.5 block text-sm font-medium text-text"
              >
                Subtitle
              </label>
              <Input
                id="export-subtitle"
                value={subtitle}
                onChange={(event) => setSubtitle(event.target.value)}
                placeholder="Optional subtitle"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 rounded-2xl border border-border bg-panelAlt px-4 py-3 text-sm text-text">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeTitlePage}
                onChange={(event) => setIncludeTitlePage(event.target.checked)}
              />
              Include title page
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeChapterNumbers}
                onChange={(event) => setIncludeChapterNumbers(event.target.checked)}
              />
              Prefix chapter numbers
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeSceneDividers}
                onChange={(event) => setIncludeSceneDividers(event.target.checked)}
              />
              Render scene breaks (* * *)
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-text">
                Chapters ({selectedChapterIds.length}/{bookChapters.length})
              </span>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  type="button"
                  className="h-7 px-2 text-xs"
                  onClick={() => setSelectedChapterIds(bookChapters.map((c) => c.id))}
                >
                  Select All
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  className="h-7 px-2 text-xs"
                  onClick={() => setSelectedChapterIds([])}
                >
                  Clear
                </Button>
              </div>
            </div>

            {bookChapters.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-textMuted">
                No chapters in this book yet.
              </div>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-2xl border border-border bg-panelAlt p-3">
                {bookChapters.map((chapter) => (
                  <label
                    key={chapter.id}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-panel"
                  >
                    <span className="flex items-center gap-2 text-text">
                      <input
                        type="checkbox"
                        checked={selectedChapterIds.includes(chapter.id)}
                        onChange={() => toggleChapter(chapter.id)}
                      />
                      <FileText className="h-3.5 w-3.5 text-textMuted" />
                      <span>{chapter.title}</span>
                    </span>
                    <span className="text-xs text-textMuted">{chapter.wordCount} words</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {exportError ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {exportError}
            </div>
          ) : null}

          {exportSuccess ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-all">{exportSuccess}</span>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  )
}
