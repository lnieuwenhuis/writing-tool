import { DndContext, type DragEndEvent, useDraggable, useDroppable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { CHAPTER_STATUSES, STATUS_LABELS, type ChapterStatus } from '@shared/types'
import { EmptyState, SectionTitle } from '../common/ui'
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

  const activeBook = books.find((book) => book.id === selectedBookId)
  const bookChapters = chapters
    .filter((chapter) => chapter.bookId === selectedBookId)
    .sort((left, right) => left.sortOrder - right.sortOrder)
  const wordsToday = recentSessions[0]?.date === localDate() ? recentSessions[0].wordsWritten : 0
  const totalWords = bookChapters.reduce((sum, chapter) => sum + chapter.wordCount, 0)
  const goal = settings?.dailyWordCountGoal ?? 1000
  const bookGoal = activeBook?.wordCountGoal ?? 100000

  if (!activeBook) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState
            title="Choose a book"
            description="The dashboard shows chapter status flow, current word count, and daily goal progress."
          />
        </div>
      </div>
    )
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <SectionTitle
          title={`${activeBook.title} Dashboard`}
          subtitle="Track chapter progress, daily output, and overall word count in one place."
        />

        <div className="grid gap-4 md:grid-cols-3">
          <MetricCard title="Total Words" value={totalWords.toLocaleString()} detail={`${bookChapters.length} chapters`} />
          <MetricCard
            title="Daily Goal"
            value={`${wordsToday}/${goal}`}
            detail={`${Math.min(100, Math.round((wordsToday / Math.max(goal, 1)) * 100))}% complete`}
          />
          <MetricCard
            title="Book Goal"
            value={`${totalWords}/${bookGoal}`}
            detail={`${Math.min(100, Math.round((totalWords / Math.max(bookGoal, 1)) * 100))}% complete`}
          />
        </div>

        <DndContext
          onDragEnd={(event) => {
            void handleDragEnd(event, setChapterStatus)
          }}
        >
          <div className="grid gap-4 xl:grid-cols-4">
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

        <div className="grid gap-4 lg:grid-cols-[1.4fr,1fr]">
          <section className="rounded-3xl border border-border bg-panel p-5">
            <SectionTitle title="Book Overview" subtitle="Status totals and rough completion trends." />
            <div className="mt-4 space-y-3">
              {CHAPTER_STATUSES.map((status) => {
                const count = bookChapters.filter((chapter) => chapter.status === status).length
                const percent = bookChapters.length ? Math.round((count / bookChapters.length) * 100) : 0
                return (
                  <div key={status}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="text-text">{STATUS_LABELS[status]}</span>
                      <span className="text-textMuted">
                        {count} chapters ({percent}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-panelAlt">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="rounded-3xl border border-border bg-panel p-5">
            <SectionTitle title="Recent Sessions" subtitle="Words written by day." />
            <div className="mt-4 space-y-3">
              {recentSessions.slice(0, 5).map((session) => (
                <div key={session.date} className="flex items-center justify-between rounded-2xl bg-panelAlt px-4 py-3 text-sm">
                  <span className="text-text">{session.date}</span>
                  <span className="font-medium text-textMuted">{session.wordsWritten} words</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

function MetricCard({ title, value, detail }: { title: string; value: string; detail: string }): JSX.Element {
  return (
    <div className="rounded-3xl border border-border bg-panel p-5">
      <div className="text-sm text-textMuted">{title}</div>
      <div className="mt-2 text-3xl font-semibold text-text">{value}</div>
      <div className="mt-2 text-sm text-textMuted">{detail}</div>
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
          <DraggableCard key={chapter.id} chapter={chapter} onClick={() => void onOpenChapter(chapter.id)} />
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
      <div className="mt-1 text-xs text-textMuted">{chapter.wordCount} words</div>
    </button>
  )
}

async function handleDragEnd(
  event: DragEndEvent,
  setChapterStatus: (chapterId: string, status: ChapterStatus) => Promise<void>
): Promise<void> {
  const chapterId = typeof event.active.id === 'string' ? event.active.id : undefined
  const targetStatus = typeof event.over?.id === 'string' ? (event.over.id as ChapterStatus) : undefined
  if (chapterId && targetStatus) {
    await setChapterStatus(chapterId, targetStatus)
  }
}

function localDate(): string {
  const date = new Date()
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
}
