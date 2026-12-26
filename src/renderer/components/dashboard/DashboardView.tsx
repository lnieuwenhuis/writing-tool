import { useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Download, Pencil, Search } from 'lucide-react'
import { CHAPTER_STATUSES, STATUS_LABELS, type ChapterStatus } from '@shared/types'
import { Button, EmptyState, Input, Modal, SectionTitle } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'

export function DashboardView(): JSX.Element {
  const books = useAppStore((state) => state.books)
  const chapters = useAppStore((state) => state.chapters)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const settings = useAppStore((state) => state.settings)
  const openChapter = useAppStore((state) => state.openChapter)
  const setChapterStatus = useAppStore((state) => state.setChapterStatus)
  const updateBookMeta = useAppStore((state) => state.updateBookMeta)
  const setSearchModalOpen = useAppStore((state) => state.setSearchModalOpen)
  const setExportModalOpen = useAppStore((state) => state.setExportModalOpen)

  const [bookModalOpen, setBookModalOpen] = useState(false)
  const [bookTitleDraft, setBookTitleDraft] = useState('')
  const [bookSubtitleDraft, setBookSubtitleDraft] = useState('')
  const [bookGoalDraft, setBookGoalDraft] = useState('100000')

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8
      }
    })
  )

  const activeBook = books.find((book) => book.id === selectedBookId)
  const bookChapters = chapters.filter((chapter) => chapter.bookId === selectedBookId)
  const todayKey = localDate()
  const wordsToday =
    recentSessions.find((session) => session.date === todayKey)?.wordsWritten ?? 0
  const totalWords = bookChapters.reduce((sum, chapter) => sum + chapter.wordCount, 0)
  const goal = Math.max(1, settings?.dailyWordCountGoal ?? 1000)
  const bookGoal = Math.max(1, activeBook?.wordCountGoal ?? 100000)
  const streakDays = computeWritingStreak(recentSessions)

  if (!activeBook) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState
            title="Start your manuscript"
            description="Create a series and book in the left sidebar to begin drafting chapters, tracking word goals, and building your Story Bible."
          />
        </div>
      </div>
    )
  }

  const openBookSettings = (): void => {
    setBookTitleDraft(activeBook.title)
    setBookSubtitleDraft(activeBook.subtitle ?? '')
    setBookGoalDraft(String(activeBook.wordCountGoal ?? 100000))
    setBookModalOpen(true)
  }

  const saveBookSettings = async (): Promise<void> => {
    const parsedGoal = Math.max(100, Number(bookGoalDraft) || 100000)
    await updateBookMeta(activeBook.id, {
      title: bookTitleDraft.trim() || activeBook.title,
      subtitle: bookSubtitleDraft.trim() || undefined,
      wordCountGoal: parsedGoal
    })
    setBookModalOpen(false)
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <SectionTitle
          title={`${activeBook.title} Dashboard`}
          subtitle={
            activeBook.subtitle
              ? `${activeBook.subtitle} — Track chapter progress, daily output, and manuscript goals.`
              : 'Track chapter progress, daily output, and overall word count in one place.'
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" type="button" onClick={openBookSettings}>
                <Pencil className="mr-2 h-4 w-4" />
                Book Details &amp; Goal
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => setSearchModalOpen(true)}
              >
                <Search className="mr-2 h-4 w-4" />
                Search Book
              </Button>
              <Button type="button" onClick={() => setExportModalOpen(true)}>
                <Download className="mr-2 h-4 w-4" />
                Export Book
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <MetricCard
            title="Total Words"
            value={totalWords.toLocaleString()}
            detail={`${bookChapters.length} chapter${bookChapters.length === 1 ? '' : 's'} · ~${Math.max(1, Math.ceil(totalWords / 250)).toLocaleString()} min read`}
          />
          <MetricCard
            title="Daily Goal"
            value={`${wordsToday.toLocaleString()} / ${goal.toLocaleString()}`}
            detail={`${Math.min(100, Math.round((wordsToday / goal) * 100))}% complete${streakDays > 0 ? ` · ${streakDays}-day streak` : ''}`}
            progressPercent={Math.min(100, Math.round((wordsToday / goal) * 100))}
          />
          <MetricCard
            title="Book Goal"
            value={`${totalWords.toLocaleString()} / ${bookGoal.toLocaleString()}`}
            detail={`${Math.min(100, Math.round((totalWords / bookGoal) * 100))}% complete`}
            progressPercent={Math.min(100, Math.round((totalWords / bookGoal) * 100))}
          />
        </div>

        <DndContext
          sensors={sensors}
          onDragEnd={(event) => {
            void handleDragEnd(event, setChapterStatus)
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {CHAPTER_STATUSES.map((status) => (
              <KanbanColumn
                key={status}
                status={status}
                chapters={bookChapters.filter((chapter) => chapter.status === status)}
                onOpenChapter={openChapter}
              />
            ))}
          </div>
        </DndContext>

        <div className="grid gap-4 xl:grid-cols-[1.4fr,1fr]">
          <section className="min-w-0 rounded-3xl border border-border bg-panel p-5">
            <SectionTitle
              title="Book Overview"
              subtitle="Status totals and rough completion trends."
            />
            <div className="mt-4 space-y-3">
              {CHAPTER_STATUSES.map((status) => {
                const count = bookChapters.filter((chapter) => chapter.status === status).length
                const percent = bookChapters.length
                  ? Math.round((count / bookChapters.length) * 100)
                  : 0
                return (
                  <div key={status}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="text-text">{STATUS_LABELS[status]}</span>
                      <span className="whitespace-nowrap text-textMuted">
                        {count} {count === 1 ? 'chapter' : 'chapters'} ({percent}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-panelAlt">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="min-w-0 rounded-3xl border border-border bg-panel p-5">
            <SectionTitle title="Recent Sessions" subtitle="Words written by day." />
            {recentSessions.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-border bg-panelAlt px-4 py-6 text-center text-sm text-textMuted">
                No writing sessions logged yet. Start drafting a chapter to track daily output.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {recentSessions.slice(0, 7).map((session) => {
                  const pct = Math.min(100, Math.round((session.wordsWritten / goal) * 100))
                  return (
                    <div
                      key={session.date}
                      className="rounded-2xl bg-panelAlt px-4 py-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="whitespace-nowrap text-text">{session.date}</span>
                        <span className="whitespace-nowrap font-medium text-textMuted">
                          {session.wordsWritten.toLocaleString()} words ({pct}%)
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        title="Book Details & Word Goal"
        description="Update book title, subtitle, and target manuscript word count."
        maxWidthClass="max-w-lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setBookModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="book-details-form">
              Save Book Details
            </Button>
          </div>
        }
      >
        <form
          id="book-details-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void saveBookSettings()
          }}
        >
          <div>
            <label htmlFor="book-title-edit" className="mb-1.5 block text-sm font-medium text-text">
              Book Title
            </label>
            <Input
              id="book-title-edit"
              value={bookTitleDraft}
              onChange={(event) => setBookTitleDraft(event.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="book-subtitle-edit"
              className="mb-1.5 block text-sm font-medium text-text"
            >
              Subtitle
            </label>
            <Input
              id="book-subtitle-edit"
              value={bookSubtitleDraft}
              onChange={(event) => setBookSubtitleDraft(event.target.value)}
              placeholder="Optional subtitle"
            />
          </div>
          <div>
            <label htmlFor="book-goal-edit" className="mb-1.5 block text-sm font-medium text-text">
              Book Word Count Goal
            </label>
            <Input
              id="book-goal-edit"
              type="number"
              min={100}
              step={100}
              value={bookGoalDraft}
              onChange={(event) => setBookGoalDraft(event.target.value)}
            />
          </div>
        </form>
      </Modal>
    </div>
  )
}

function MetricCard({
  title,
  value,
  detail,
  progressPercent
}: {
  title: string
  value: string
  detail: string
  progressPercent?: number
}): JSX.Element {
  return (
    <div className="min-w-0 rounded-3xl border border-border bg-panel p-5">
      <div className="text-sm text-textMuted">{title}</div>
      <div className="mt-2 break-words text-2xl font-semibold text-text xl:text-3xl">{value}</div>
      <div className="mt-2 text-sm text-textMuted">{detail}</div>
      {typeof progressPercent === 'number' ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-panelAlt">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}

function KanbanColumn({
  status,
  chapters,
  onOpenChapter
}: {
  status: ChapterStatus
  chapters: Array<{ id: string; title: string; wordCount: number }>
  onOpenChapter: (chapterId: string) => Promise<void>
}): JSX.Element {
  const { setNodeRef, isOver } = useDroppable({
    id: status
  })

  return (
    <section
      ref={setNodeRef}
      className={cn(
        'min-h-[320px] rounded-3xl border border-border bg-panel p-4 transition',
        isOver && 'border-accent bg-accentMuted/20'
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="font-medium text-text">{STATUS_LABELS[status]}</div>
        <div className="text-xs text-textMuted">{chapters.length}</div>
      </div>

      <div className="space-y-3">
        {chapters.map((chapter) => (
          <DraggableCard
            key={chapter.id}
            chapter={chapter}
            onClick={() => void onOpenChapter(chapter.id)}
          />
        ))}
      </div>
    </section>
  )
}

function DraggableCard({
  chapter,
  onClick
}: {
  chapter: { id: string; title: string; wordCount: number }
  onClick: () => void
}): JSX.Element {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: chapter.id
  })

  return (
    <button
      ref={setNodeRef}
      type="button"
      style={{
        transform: CSS.Translate.toString(transform)
      }}
      className={cn(
        'w-full rounded-2xl border border-border bg-panelAlt px-4 py-3 text-left shadow-sm transition hover:border-accent/40',
        isDragging && 'opacity-70'
      )}
      onClick={onClick}
      {...listeners}
      {...attributes}
    >
      <div className="font-medium text-text">{chapter.title}</div>
      <div className="mt-1 text-xs text-textMuted">{chapter.wordCount.toLocaleString()} words</div>
    </button>
  )
}

async function handleDragEnd(
  event: DragEndEvent,
  setChapterStatus: (chapterId: string, status: ChapterStatus) => Promise<void>
): Promise<void> {
  const chapterId = typeof event.active.id === 'string' ? event.active.id : undefined
  const targetStatus =
    typeof event.over?.id === 'string' ? (event.over.id as ChapterStatus) : undefined
  if (chapterId && targetStatus) {
    await setChapterStatus(chapterId, targetStatus)
  }
}

function computeWritingStreak(sessions: Array<{ date: string; wordsWritten: number }>): number {
  const activeDates = new Set(
    sessions.filter((item) => item.wordsWritten > 0).map((item) => item.date)
  )
  let streak = 0
  const cursor = new Date()

  // Allow streak to start from today or yesterday if user hasn't written today yet.
  if (!activeDates.has(formatDate(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
  }

  while (activeDates.has(formatDate(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

function localDate(): string {
  return formatDate(new Date())
}

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
}
