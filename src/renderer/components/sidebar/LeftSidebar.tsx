import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpenText,
  Download,
  LayoutDashboard,
  Plus,
  ScrollText,
  Search,
  Settings2,
  Trash2
} from 'lucide-react'
import { APP_NAME, APP_TAGLINE } from '@shared/app-metadata'
import { Button, EmptyState, Input, Modal, Select } from '../common/ui'
import { AppLogo } from '../common/AppLogo'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { CHAPTER_STATUSES, type ChapterStatus, type ChapterSummary } from '@shared/types'
import { cn } from '@renderer/lib/cn'

export function LeftSidebar(): JSX.Element {
  const series = useAppStore((state) => state.series)
  const books = useAppStore((state) => state.books)
  const chapters = useAppStore((state) => state.chapters)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const lastOpenedChapterId = useAppStore((state) => state.lastOpenedChapterId)
  const centerView = useAppStore((state) => state.centerView)
  const selectSeries = useAppStore((state) => state.selectSeries)
  const selectBook = useAppStore((state) => state.selectBook)
  const openChapter = useAppStore((state) => state.openChapter)
  const createSeries = useAppStore((state) => state.createSeries)
  const createBook = useAppStore((state) => state.createBook)
  const createChapter = useAppStore((state) => state.createChapter)
  const deleteChapter = useAppStore((state) => state.deleteChapter)
  const reorderBookChapters = useAppStore((state) => state.reorderBookChapters)
  const setCenterView = useAppStore((state) => state.setCenterView)
  const setChapterStatus = useAppStore((state) => state.setChapterStatus)
  const setSearchModalOpen = useAppStore((state) => state.setSearchModalOpen)
  const setExportModalOpen = useAppStore((state) => state.setExportModalOpen)

  const [newSeriesName, setNewSeriesName] = useState('')
  const [newBookName, setNewBookName] = useState('')
  const [newChapterName, setNewChapterName] = useState('')
  const [chapterToDelete, setChapterToDelete] = useState<ChapterSummary | null>(null)

  const seriesBooks = useMemo(
    () => books.filter((book) => book.seriesId === selectedSeriesId),
    [books, selectedSeriesId]
  )
  const bookChapters = useMemo(
    () => chapters.filter((chapter) => chapter.bookId === selectedBookId),
    [chapters, selectedBookId]
  )
  const seriesTotalWords = useMemo(
    () =>
      chapters
        .filter((chapter) => chapter.seriesId === selectedSeriesId)
        .reduce((sum, chapter) => sum + chapter.wordCount, 0),
    [chapters, selectedSeriesId]
  )

  const moveChapter = async (index: number, direction: -1 | 1): Promise<void> => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= bookChapters.length) {
      return
    }
    const ids = bookChapters.map((chapter) => chapter.id)
    const [moved] = ids.splice(index, 1)
    ids.splice(targetIndex, 0, moved)
    await reorderBookChapters(ids)
  }

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-border bg-panel">
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <AppLogo className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <div className="text-base font-semibold leading-tight text-text">{APP_NAME}</div>
            <div className="mt-0.5 text-[11px] uppercase tracking-[0.22em] text-textMuted">
              {APP_TAGLINE}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-3.5 overflow-y-auto px-3.5 py-3">
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">
              Series
            </div>
            {selectedSeriesId ? (
              <div className="text-[11px] text-textMuted">
                {seriesTotalWords.toLocaleString()} words
              </div>
            ) : null}
          </div>
          <Select
            aria-label="Select series"
            value={selectedSeriesId ?? ''}
            onChange={(event) => void selectSeries(event.target.value)}
          >
            <option value="" disabled>
              Select a series
            </option>
            {series.map((seriesEntry) => (
              <option key={seriesEntry.id} value={seriesEntry.id}>
                {seriesEntry.name}
              </option>
            ))}
          </Select>
          <InlineCreator
            value={newSeriesName}
            placeholder="New series name"
            onChange={setNewSeriesName}
            onSubmit={async () => {
              if (!newSeriesName.trim()) {
                return
              }
              await createSeries(newSeriesName.trim())
              setNewSeriesName('')
            }}
          />
        </section>

        <section className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">Book</div>
          <Select
            aria-label="Select book"
            value={selectedBookId ?? ''}
            onChange={(event) => void selectBook(event.target.value)}
            disabled={!selectedSeriesId}
          >
            <option value="" disabled>
              Select a book
            </option>
            {seriesBooks.map((book) => (
              <option key={book.id} value={book.id}>
                {book.title}
              </option>
            ))}
          </Select>
          <InlineCreator
            value={newBookName}
            placeholder="New book title"
            onChange={setNewBookName}
            onSubmit={async () => {
              if (!newBookName.trim()) {
                return
              }
              await createBook(newBookName.trim())
              setNewBookName('')
            }}
            disabled={!selectedSeriesId}
          />
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">
              Chapters
            </div>
            <Button
              variant="ghost"
              type="button"
              aria-label="Add quick chapter"
              className="h-8 px-2"
              onClick={async () => {
                const defaultName = `Chapter ${bookChapters.length + 1}`
                await createChapter(defaultName)
              }}
              disabled={!selectedBookId}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>

          <InlineCreator
            value={newChapterName}
            placeholder="New chapter title"
            onChange={setNewChapterName}
            onSubmit={async () => {
              if (!newChapterName.trim()) {
                return
              }
              await createChapter(newChapterName.trim())
              setNewChapterName('')
            }}
            disabled={!selectedBookId}
          />

          {bookChapters.length === 0 ? (
            <EmptyState
              title="No chapters yet"
              description="Create a chapter to start scene planning and drafting."
            />
          ) : (
            <div className="space-y-2">
              {bookChapters.map((chapter, index) => (
                <div
                  key={chapter.id}
                  className={cn(
                    'group rounded-2xl border px-3 py-2.5 transition',
                    centerView.type === 'chapter' && centerView.chapterId === chapter.id
                      ? 'border-accent bg-accentMuted/50'
                      : 'border-border bg-panelAlt hover:border-accent/40 hover:bg-panel'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => void openChapter(chapter.id)}
                    >
                      <div className="truncate text-sm font-medium text-text">{chapter.title}</div>
                      <div className="mt-1 text-xs text-textMuted">
                        {chapter.wordCount.toLocaleString()} words
                      </div>
                    </button>
                    <StatusBadge
                      status={chapter.status}
                      onClick={() => void setChapterStatus(chapter.id, nextStatus(chapter.status))}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-end gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={`Move ${chapter.title} up`}
                      onClick={() => void moveChapter(index, -1)}
                      className="rounded-lg p-1 text-textMuted hover:bg-panel hover:text-text disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === bookChapters.length - 1}
                      aria-label={`Move ${chapter.title} down`}
                      onClick={() => void moveChapter(index, 1)}
                      className="rounded-lg p-1 text-textMuted hover:bg-panel hover:text-text disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${chapter.title}`}
                      onClick={() => setChapterToDelete(chapter)}
                      className="rounded-lg p-1 text-textMuted hover:bg-panel hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">
            Views &amp; Tools
          </div>
          <NavButton
            icon={<LayoutDashboard className="h-4 w-4" />}
            label="Dashboard"
            active={centerView.type === 'dashboard'}
            onClick={() => setCenterView({ type: 'dashboard' })}
          />
          <NavButton
            icon={<ScrollText className="h-4 w-4" />}
            label="Arc Planner"
            active={centerView.type === 'arc-planner'}
            onClick={() => {
              if (selectedBookId) {
                setCenterView({ type: 'arc-planner', bookId: selectedBookId })
              }
            }}
          />
          <NavButton
            icon={<BookOpenText className="h-4 w-4" />}
            label="Current Draft"
            active={centerView.type === 'chapter'}
            onClick={() => {
              const target =
                bookChapters.find((chapter) => chapter.id === lastOpenedChapterId) ??
                bookChapters[0]
              if (target) {
                void openChapter(target.id)
              }
            }}
          />
          <NavButton
            icon={<Search className="h-4 w-4" />}
            label="Search Book"
            active={false}
            disabled={!selectedBookId}
            onClick={() => setSearchModalOpen(true)}
          />
          <NavButton
            icon={<Download className="h-4 w-4" />}
            label="Export Book"
            active={false}
            disabled={!selectedBookId}
            onClick={() => setExportModalOpen(true)}
          />
          <NavButton
            icon={<Settings2 className="h-4 w-4" />}
            label="Settings"
            active={centerView.type === 'settings'}
            onClick={() => setCenterView({ type: 'settings' })}
          />
        </section>
      </div>

      <Modal
        open={Boolean(chapterToDelete)}
        title="Delete Chapter?"
        description="A safety backup snapshot is saved to local history before removing the chapter."
        onClose={() => setChapterToDelete(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-textMuted">
            Delete <strong className="text-text">{chapterToDelete?.title}</strong> (
            {chapterToDelete?.wordCount.toLocaleString()} words)?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setChapterToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              type="button"
              onClick={() => {
                if (chapterToDelete) {
                  void deleteChapter(chapterToDelete.id)
                }
                setChapterToDelete(null)
              }}
            >
              Delete Chapter
            </Button>
          </div>
        </div>
      </Modal>
    </aside>
  )
}

function InlineCreator({
  value,
  placeholder,
  onChange,
  onSubmit,
  disabled
}: {
  value: string
  placeholder: string
  onChange: (value: string) => void
  onSubmit: () => Promise<void>
  disabled?: boolean
}): JSX.Element {
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void onSubmit()
      }}
    >
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="h-8 px-2.5 py-1 text-xs"
      />
      <Button type="submit" className="h-8 px-2.5 text-xs" disabled={disabled || !value.trim()}>
        Add
      </Button>
    </form>
  )
}

function NavButton({
  icon,
  label,
  active,
  disabled,
  onClick
}: {
  icon: JSX.Element
  label: string
  active: boolean
  disabled?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl border px-3 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
        active
          ? 'border-accent bg-accentMuted/40 text-text'
          : 'border-border bg-panelAlt text-textMuted hover:text-text'
      )}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function StatusBadge({
  status,
  onClick
}: {
  status: ChapterStatus
  onClick?: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 rounded-full px-2 py-1 text-[11px] font-medium uppercase tracking-wide',
        status === 'planned' && 'bg-slate-500/15 text-slate-500',
        status === 'scenes' && 'bg-warning/15 text-warning',
        status === 'written' && 'bg-accent/15 text-accent',
        status === 'revised' && 'bg-success/15 text-success'
      )}
      title="Click to advance status"
    >
      {getChapterStatusLabel(status)}
    </button>
  )
}

function nextStatus(status: ChapterStatus): ChapterStatus {
  const index = CHAPTER_STATUSES.indexOf(status)
  return CHAPTER_STATUSES[(index + 1) % CHAPTER_STATUSES.length]
}
