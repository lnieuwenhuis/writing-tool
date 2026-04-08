import { useMemo, useState } from 'react'
import { BookOpenText, LayoutDashboard, Plus, ScrollText, Settings2 } from 'lucide-react'
import { APP_NAME, APP_TAGLINE } from '@shared/app-metadata'
import { Button, EmptyState, Input, Select } from '../common/ui'
import { AppLogo } from '../common/AppLogo'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { CHAPTER_STATUSES, type ChapterStatus } from '@shared/types'
import { cn } from '@renderer/lib/cn'

export function LeftSidebar(): JSX.Element {
  const series = useAppStore((state) => state.series)
  const books = useAppStore((state) => state.books)
  const chapters = useAppStore((state) => state.chapters)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const centerView = useAppStore((state) => state.centerView)
  const selectSeries = useAppStore((state) => state.selectSeries)
  const selectBook = useAppStore((state) => state.selectBook)
  const openChapter = useAppStore((state) => state.openChapter)
  const createSeries = useAppStore((state) => state.createSeries)
  const createBook = useAppStore((state) => state.createBook)
  const createChapter = useAppStore((state) => state.createChapter)
  const setCenterView = useAppStore((state) => state.setCenterView)
  const setChapterStatus = useAppStore((state) => state.setChapterStatus)
  const [newSeriesName, setNewSeriesName] = useState('')
  const [newBookName, setNewBookName] = useState('')
  const [newChapterName, setNewChapterName] = useState('')

  const seriesBooks = useMemo(
    () => books.filter((book) => book.seriesId === selectedSeriesId),
    [books, selectedSeriesId]
  )
  const bookChapters = useMemo(
    () =>
      chapters
        .filter((chapter) => chapter.bookId === selectedBookId)
        .sort((left, right) => left.sortOrder - right.sortOrder),
    [chapters, selectedBookId]
  )

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-border bg-panel">
      <div className="border-b border-border px-4 py-4">
        <div className="flex items-center gap-3">
          <AppLogo className="h-10 w-10 shrink-0" />
          <div className="min-w-0">
            <div className="text-lg font-semibold text-text">{APP_NAME}</div>
            <div className="mt-1 text-xs uppercase tracking-[0.24em] text-textMuted">{APP_TAGLINE}</div>
          </div>
        </div>
      </div>

      <div className="space-y-5 overflow-y-auto px-4 py-4">
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">Series</div>
          </div>
          <Select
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
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">Chapters</div>
            <Button
              variant="ghost"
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
              {bookChapters.map((chapter) => (
                <button
                  key={chapter.id}
                  className={cn(
                    'w-full rounded-2xl border px-3 py-3 text-left transition',
                    centerView.type === 'chapter' && centerView.chapterId === chapter.id
                      ? 'border-accent bg-accentMuted/50'
                      : 'border-border bg-panelAlt hover:border-accent/40 hover:bg-panel'
                  )}
                  onClick={() => void openChapter(chapter.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-text">{chapter.title}</div>
                      <div className="mt-1 text-xs text-textMuted">{chapter.wordCount} words</div>
                    </div>
                    <StatusBadge
                      status={chapter.status}
                      onClick={(event) => {
                        event.stopPropagation()
                        void setChapterStatus(chapter.id, nextStatus(chapter.status))
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-[0.2em] text-textMuted">Views</div>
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
              const currentChapter = bookChapters[0]
              if (currentChapter) {
                void openChapter(currentChapter.id)
              }
            }}
          />
          <NavButton
            icon={<Settings2 className="h-4 w-4" />}
            label="Settings"
            active={centerView.type === 'settings'}
            onClick={() => setCenterView({ type: 'settings' })}
          />
        </section>
      </div>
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
      />
      <Button type="submit" disabled={disabled || !value.trim()}>
        Add
      </Button>
    </form>
  )
}

function NavButton({
  icon,
  label,
  active,
  onClick
}: {
  icon: JSX.Element
  label: string
  active: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      className={cn(
        'flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-sm transition',
        active ? 'border-accent bg-accentMuted/40 text-text' : 'border-border bg-panelAlt text-textMuted hover:text-text'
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
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full px-2 py-1 text-[11px] font-medium uppercase tracking-wide',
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
