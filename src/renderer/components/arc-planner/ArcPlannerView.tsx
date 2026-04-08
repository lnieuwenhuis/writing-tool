import { useEffect, useMemo, useState } from 'react'
import { nanoid } from 'nanoid'
import { Plus, Trash2 } from 'lucide-react'
import type { ArcChapterPlan, BibleEntry, BibleField } from '@shared/types'
import { Button, EmptyState, Input, Modal, SectionTitle, TextArea } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'

export function ArcPlannerView({ bookId }: { bookId: string }): JSX.Element {
  const books = useAppStore((state) => state.books)
  const bibleEntries = useAppStore((state) => state.bibleEntries)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const setBibleScope = useAppStore((state) => state.setBibleScope)
  const setBibleCategoryId = useAppStore((state) => state.setBibleCategoryId)
  const saveBibleEntry = useAppStore((state) => state.saveBibleEntry)
  const deleteBibleEntry = useAppStore((state) => state.deleteBibleEntry)
  const [editingEntry, setEditingEntry] = useState<BibleEntry | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)

  const activeBook = books.find((book) => book.id === bookId)
  const arcEntries = useMemo(
    () =>
      bibleEntries
        .filter((entry) => entry.categoryId === 'arcs')
        .sort((left, right) => left.name.localeCompare(right.name)),
    [bibleEntries]
  )

  useEffect(() => {
    void setBibleScope('book')
    setBibleCategoryId('arcs')
  }, [bookId, setBibleCategoryId, setBibleScope])

  if (!activeBook) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState title="Choose a book" description="Arc planning lives at the book level." />
        </div>
      </div>
    )
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <SectionTitle
          title={`${activeBook.title} Arc Planner`}
          subtitle="Book-level arcs and plot points live here while the Bible panel stays available on the right."
          actions={
            <Button
              onClick={() => {
                setEditingEntry(null)
                setEditorOpen(true)
              }}
            >
              Add Arc
            </Button>
          }
        />

        {arcEntries.length === 0 ? (
          <EmptyState
            title="No arcs yet"
            description="Create a book arc, then break it down into chapter-by-chapter planning notes."
            action={
              <Button
                onClick={() => {
                  setEditingEntry(null)
                  setEditorOpen(true)
                }}
              >
                Add First Arc
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {arcEntries.map((entry) => (
              <article key={entry.id} className="rounded-3xl border border-border bg-panel p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs uppercase tracking-[0.2em] text-textMuted">Arc</div>
                    <h2 className="mt-2 text-lg font-semibold text-text">{decodeHtmlEntities(entry.name)}</h2>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      className="h-8 px-3"
                      onClick={() => {
                        setEditingEntry(entry)
                        setEditorOpen(true)
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-8 px-2 text-danger hover:text-danger"
                      onClick={() => void deleteBibleEntry(entry.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="text-sm font-medium text-text">Arc Summary</div>
                  <div className="mt-1 whitespace-pre-wrap text-sm text-textMuted">
                    {extractArcSummary(entry) || 'No arc summary yet.'}
                  </div>
                </div>

                <div className="mt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-medium text-text">Chapters</div>
                    <div className="text-xs text-textMuted">
                      {normalizeArcChapters(entry).length} planned
                    </div>
                  </div>

                  {normalizeArcChapters(entry).length === 0 ? (
                    <div className="mt-2 rounded-2xl border border-dashed border-border bg-panelAlt px-4 py-4 text-sm text-textMuted">
                      No chapters in this arc yet.
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {normalizeArcChapters(entry).map((chapter, index) => (
                        <div key={chapter.id} className="rounded-2xl border border-border bg-panelAlt p-4">
                          <div className="text-xs uppercase tracking-[0.18em] text-textMuted">
                            Chapter {index + 1}
                          </div>
                          <div className="mt-2 text-sm font-semibold text-text">
                            {chapter.title || `Untitled Chapter ${index + 1}`}
                          </div>
                          <div className="mt-2 whitespace-pre-wrap text-sm text-textMuted">
                            {chapter.summary || 'No chapter summary yet.'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <ArcEditorModal
        open={editorOpen}
        entry={editingEntry ?? undefined}
        seriesId={selectedSeriesId}
        bookId={bookId}
        onClose={() => {
          setEditingEntry(null)
          setEditorOpen(false)
        }}
        onSave={async (entry) => {
          await saveBibleEntry(entry)
          setEditingEntry(null)
          setEditorOpen(false)
        }}
      />
    </div>
  )
}

interface ArcDraft {
  id: string
  name: string
  summary: string
  chapters: ArcChapterPlan[]
}

function ArcEditorModal({
  open,
  entry,
  seriesId,
  bookId,
  onClose,
  onSave
}: {
  open: boolean
  entry?: BibleEntry
  seriesId?: string
  bookId: string
  onClose: () => void
  onSave: (entry: BibleEntry) => Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState<ArcDraft>(() => createArcDraft(entry))

  useEffect(() => {
    if (open) {
      setDraft(createArcDraft(entry))
    }
  }, [entry, open])

  return (
    <Modal
      open={open}
      title={entry ? 'Edit Arc' : 'New Arc'}
      description="Build an arc out chapter by chapter. Each planned chapter gets a title and a short summary."
      onClose={onClose}
    >
      <div className="space-y-5">
        <div>
          <label className="mb-2 block text-sm font-medium text-text">Arc Name</label>
          <Input
            value={draft.name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            placeholder="Act 1, Tournament Arc, Escape Arc..."
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-medium text-text">Arc Summary</label>
          <TextArea
            rows={4}
            value={draft.summary}
            onChange={(event) => setDraft((current) => ({ ...current, summary: event.target.value }))}
            placeholder="What is this arc about overall?"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-text">Chapter Plan</div>
              <div className="text-xs text-textMuted">Give each chapter a name and a short summary.</div>
            </div>
            <Button
              variant="secondary"
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  chapters: [...current.chapters, createEmptyArcChapter()]
                }))
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              Add Chapter
            </Button>
          </div>

          {draft.chapters.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-panelAlt px-4 py-5 text-sm text-textMuted">
              No chapters in this arc yet.
            </div>
          ) : (
            draft.chapters.map((chapter, index) => (
              <div key={chapter.id} className="rounded-2xl border border-border bg-panelAlt p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="text-sm font-medium text-text">Chapter {index + 1}</div>
                  <Button
                    variant="ghost"
                    className="h-8 px-2 text-danger hover:text-danger"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        chapters: current.chapters.filter((entryChapter) => entryChapter.id !== chapter.id)
                      }))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-text">Chapter Name</label>
                    <Input
                      value={chapter.title}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          chapters: current.chapters.map((entryChapter) =>
                            entryChapter.id === chapter.id
                              ? { ...entryChapter, title: event.target.value }
                              : entryChapter
                          )
                        }))
                      }
                      placeholder="Chapter 6 - First Trial"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-text">What Happens</label>
                    <TextArea
                      rows={3}
                      value={chapter.summary}
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          chapters: current.chapters.map((entryChapter) =>
                            entryChapter.id === chapter.id
                              ? { ...entryChapter, summary: event.target.value }
                              : entryChapter
                          )
                        }))
                      }
                      placeholder="Dean reaches the city, meets the guild clerk, and learns the first cost of surviving here."
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (!seriesId) {
                return
              }

              void onSave(buildArcEntry(entry, draft, seriesId, bookId))
            }}
            disabled={!seriesId || !draft.name.trim()}
          >
            Save Arc
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function createArcDraft(entry?: BibleEntry): ArcDraft {
  return {
    id: entry?.id ?? '',
    name: decodeHtmlEntities(entry?.name ?? ''),
    summary: extractArcSummary(entry),
    chapters: normalizeArcChapters(entry)
  }
}

function normalizeArcChapters(entry?: BibleEntry): ArcChapterPlan[] {
  return (entry?.arcChapters ?? []).map((chapter, index) => ({
    id: chapter.id || nanoid(10),
    title: decodeHtmlEntities(chapter.title || `Chapter ${index + 1}`),
    summary: chapter.summary ?? ''
  }))
}

function createEmptyArcChapter(): ArcChapterPlan {
  return {
    id: nanoid(10),
    title: '',
    summary: ''
  }
}

function extractArcSummary(entry?: BibleEntry): string {
  if (!entry) {
    return ''
  }

  const summaryField = findArcSummaryField(entry.fields)
  if (!summaryField || typeof summaryField.value !== 'string') {
    return ''
  }

  return summaryField.value
}

function findArcSummaryField(fields: BibleField[]): BibleField | undefined {
  const preferredLabels = new Set(['summary', 'notes', 'details'])

  return (
    fields.find(
      (field) => typeof field.value === 'string' && preferredLabels.has(field.label.trim().toLowerCase())
    ) ?? fields.find((field) => typeof field.value === 'string')
  )
}

function buildArcEntry(
  existingEntry: BibleEntry | undefined,
  draft: ArcDraft,
  seriesId: string,
  bookId: string
): BibleEntry {
  const summaryField = findArcSummaryField(existingEntry?.fields ?? [])
  const chapterPlanField = (existingEntry?.fields ?? []).find(
    (field) => field.label.trim().toLowerCase() === 'chapter plan'
  )
  const nextSummaryField: BibleField = {
    id: summaryField?.id ?? nanoid(10),
    label: summaryField?.label ?? 'Summary',
    type: summaryField?.type ?? 'text',
    value: draft.summary.trim()
  }
  const nextChapterPlanField: BibleField = {
    id: chapterPlanField?.id ?? nanoid(10),
    label: 'Chapter Plan',
    type: 'text',
    value: formatArcChapters(draft.chapters)
  }
  const preservedFields = (existingEntry?.fields ?? []).filter(
    (field) => field.id !== nextSummaryField.id && field.id !== nextChapterPlanField.id
  )

  return {
    id: existingEntry?.id ?? draft.id,
    categoryId: 'arcs',
    scope: 'book',
    seriesId,
    bookId,
    name: draft.name.trim(),
    tags: existingEntry?.tags ?? [],
    fields: [nextSummaryField, nextChapterPlanField, ...preservedFields],
    arcChapters: draft.chapters
      .map((chapter) => ({
        id: chapter.id || nanoid(10),
        title: chapter.title.trim(),
        summary: chapter.summary.trim()
      }))
      .filter((chapter) => chapter.title || chapter.summary),
    createdAt: existingEntry?.createdAt ?? new Date().toISOString(),
    updatedAt: existingEntry?.updatedAt ?? new Date().toISOString()
  }
}

function formatArcChapters(chapters: ArcChapterPlan[]): string {
  const plannedChapters = chapters
    .map((chapter) => ({
      title: chapter.title.trim(),
      summary: chapter.summary.trim()
    }))
    .filter((chapter) => chapter.title || chapter.summary)

  if (plannedChapters.length === 0) {
    return ''
  }

  return plannedChapters
    .map(
      (chapter, index) =>
        `${index + 1}. ${chapter.title || `Chapter ${index + 1}`}${chapter.summary ? `\n${chapter.summary}` : ''}`
    )
    .join('\n\n')
}

function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) {
    return value
  }

  const parser = new DOMParser()
  return parser.parseFromString(value, 'text/html').documentElement.textContent ?? value
}
