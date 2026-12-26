import { useEffect, useState } from 'react'
import { nanoid } from 'nanoid'
import { BookOpen, Link2, Plus, Trash2 } from 'lucide-react'
import type { ArcChapterPlan, BibleEntry, BibleField } from '@shared/types'
import { Button, EmptyState, Input, Modal, Select, SectionTitle, TextArea } from '../common/ui'
import { getChapterStatusLabel, useAppStore } from '@renderer/stores/use-app-store'

export function ArcPlannerView({ bookId }: { bookId: string }): JSX.Element {
  const books = useAppStore((state) => state.books)
  const chapters = useAppStore((state) => state.chapters)
  const bookArcEntries = useAppStore((state) => state.bookArcEntries)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const loadBookArcs = useAppStore((state) => state.loadBookArcs)
  const saveArcEntry = useAppStore((state) => state.saveArcEntry)
  const deleteArcEntry = useAppStore((state) => state.deleteArcEntry)
  const createChapter = useAppStore((state) => state.createChapter)
  const openChapter = useAppStore((state) => state.openChapter)

  const [editingEntry, setEditingEntry] = useState<BibleEntry | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState<BibleEntry | null>(null)

  const activeBook = books.find((book) => book.id === bookId)
  const bookChapters = chapters.filter((chapter) => chapter.bookId === bookId)

  useEffect(() => {
    void loadBookArcs(bookId)
  }, [bookId, loadBookArcs])

  if (!activeBook) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState title="Choose a book" description="Arc planning lives at the book level." />
        </div>
      </div>
    )
  }

  const handleCreateAndLinkChapter = async (
    arcEntry: BibleEntry,
    arcChapter: ArcChapterPlan,
    chapterIndex: number
  ): Promise<void> => {
    const title = arcChapter.title.trim() || `Chapter ${chapterIndex + 1}`
    const created = await createChapter(title)
    if (!created) {
      return
    }
    const normalized = normalizeArcChapters(arcEntry)
    const matchedById = normalized.some((item) => item.id === arcChapter.id)
    const nextArcChapters = normalized.map((item, idx) =>
      (matchedById ? item.id === arcChapter.id : idx === chapterIndex)
        ? { ...item, linkedChapterId: created.id }
        : item
    )
    try {
      await saveArcEntry({
        ...arcEntry,
        arcChapters: nextArcChapters
      })
    } catch {
      // Store surfaces error banner.
    }
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <SectionTitle
          title={`${activeBook.title} Arc Planner`}
          subtitle="Plan book-level arcs and link planned chapters directly to your live manuscript drafts while keeping the Story Bible open on the right."
          actions={
            <Button
              type="button"
              className="shrink-0 whitespace-nowrap"
              onClick={() => {
                setEditingEntry(null)
                setEditorOpen(true)
              }}
            >
              Add Arc
            </Button>
          }
        />

        {bookArcEntries.length === 0 ? (
          <EmptyState
            title="No arcs yet"
            description="Create a book arc, break it into chapters, and link or create real chapter drafts directly from your plan."
            action={
              <Button
                type="button"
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
          <div className="grid gap-4 xl:grid-cols-2">
            {bookArcEntries.map((entry) => {
              const plannedChapters = normalizeArcChapters(entry)
              return (
                <article
                  key={entry.id}
                  className="min-w-0 rounded-3xl border border-border bg-panel p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="whitespace-nowrap text-xs uppercase tracking-[0.2em] text-textMuted">
                        Arc
                      </div>
                      <h2 className="mt-2 break-words text-lg font-semibold text-text">
                        {decodeHtmlEntities(entry.name)}
                      </h2>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        variant="ghost"
                        type="button"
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
                        type="button"
                        aria-label={`Delete arc ${entry.name}`}
                        className="h-8 px-2 text-danger hover:text-danger"
                        onClick={() => setConfirmDeleteEntry(entry)}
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
                        {plannedChapters.length} planned
                      </div>
                    </div>

                    {plannedChapters.length === 0 ? (
                      <div className="mt-2 rounded-2xl border border-dashed border-border bg-panelAlt px-4 py-4 text-sm text-textMuted">
                        No chapters in this arc yet.
                      </div>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {plannedChapters.map((chapterPlan, index) => {
                          const linked = chapterPlan.linkedChapterId
                            ? bookChapters.find((ch) => ch.id === chapterPlan.linkedChapterId)
                            : undefined

                          return (
                            <div
                              key={chapterPlan.id}
                              className="rounded-2xl border border-border bg-panelAlt p-4"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs uppercase tracking-[0.18em] text-textMuted">
                                  Chapter {index + 1}
                                </div>
                                {linked ? (
                                  <div className="flex items-center gap-2">
                                    <span className="rounded-full bg-panel px-2 py-0.5 text-[11px] font-medium text-textMuted">
                                      {getChapterStatusLabel(linked.status)} · {linked.wordCount}{' '}
                                      words
                                    </span>
                                    <Button
                                      variant="secondary"
                                      type="button"
                                      className="h-7 px-2.5 text-xs"
                                      onClick={() => void openChapter(linked.id)}
                                    >
                                      <BookOpen className="mr-1.5 h-3.5 w-3.5" />
                                      Open Draft
                                    </Button>
                                  </div>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    type="button"
                                    className="h-7 px-2.5 text-xs"
                                    onClick={() =>
                                      void handleCreateAndLinkChapter(entry, chapterPlan, index)
                                    }
                                  >
                                    <Plus className="mr-1 h-3.5 w-3.5" />
                                    Create &amp; Link Draft
                                  </Button>
                                )}
                              </div>
                              <div className="mt-2 text-sm font-semibold text-text">
                                {chapterPlan.title || `Untitled Chapter ${index + 1}`}
                              </div>
                              <div className="mt-2 whitespace-pre-wrap text-sm text-textMuted">
                                {chapterPlan.summary || 'No chapter summary yet.'}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>

      {editorOpen ? (
        <ArcEditorModal
          open={editorOpen}
          entry={editingEntry ?? undefined}
          seriesId={selectedSeriesId}
          bookId={bookId}
          bookChapters={bookChapters}
          onClose={() => {
            setEditingEntry(null)
            setEditorOpen(false)
          }}
          onSave={async (entry) => {
            try {
              await saveArcEntry(entry)
              setEditingEntry(null)
              setEditorOpen(false)
            } catch {
              // Store surfaces error banner.
            }
          }}
        />
      ) : null}

      <Modal
        open={Boolean(confirmDeleteEntry)}
        title="Delete Arc?"
        description="This permanently removes the arc plan. Linked chapter drafts will not be deleted."
        onClose={() => setConfirmDeleteEntry(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-textMuted">
            Delete <strong className="text-text">{confirmDeleteEntry?.name}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setConfirmDeleteEntry(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              type="button"
              onClick={() => {
                if (confirmDeleteEntry) {
                  void deleteArcEntry(confirmDeleteEntry.id, bookId)
                }
                setConfirmDeleteEntry(null)
              }}
            >
              Delete Arc
            </Button>
          </div>
        </div>
      </Modal>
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
  bookChapters,
  onClose,
  onSave
}: {
  open: boolean
  entry?: BibleEntry
  seriesId?: string
  bookId: string
  bookChapters: Array<{ id: string; title: string }>
  onClose: () => void
  onSave: (entry: BibleEntry) => Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState<ArcDraft>(() => createArcDraft(entry))

  return (
    <Modal
      open={open}
      title={entry ? 'Edit Arc' : 'New Arc'}
      description="Build an arc chapter by chapter and link each planned chapter to a real draft."
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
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
      }
    >
      <div className="space-y-5">
        <div>
          <label htmlFor="arc-name-input" className="mb-2 block text-sm font-medium text-text">
            Arc Name
          </label>
          <Input
            id="arc-name-input"
            value={draft.name}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
            placeholder="Act 1, Tournament Arc, Escape Arc..."
          />
        </div>

        <div>
          <label htmlFor="arc-summary-input" className="mb-2 block text-sm font-medium text-text">
            Arc Summary
          </label>
          <TextArea
            id="arc-summary-input"
            rows={4}
            value={draft.summary}
            onChange={(event) =>
              setDraft((current) => ({ ...current, summary: event.target.value }))
            }
            placeholder="What is this arc about overall?"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-text">Chapter Plan</div>
              <div className="text-xs text-textMuted">
                Give each planned chapter a title, summary, and optional link to an existing draft.
              </div>
            </div>
            <Button
              variant="secondary"
              type="button"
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
                    type="button"
                    aria-label={`Remove planned chapter ${index + 1}`}
                    className="h-8 px-2 text-danger hover:text-danger"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        chapters: current.chapters.filter(
                          (entryChapter) => entryChapter.id !== chapter.id
                        )
                      }))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-text">
                        Chapter Name
                      </label>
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
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-text">
                        <Link2 className="h-3.5 w-3.5" />
                        Linked Chapter Draft
                      </label>
                      <Select
                        value={chapter.linkedChapterId ?? ''}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            chapters: current.chapters.map((entryChapter) =>
                              entryChapter.id === chapter.id
                                ? {
                                    ...entryChapter,
                                    linkedChapterId: event.target.value || undefined
                                  }
                                : entryChapter
                            )
                          }))
                        }
                      >
                        <option value="">Not linked yet</option>
                        {bookChapters.map((realChapter) => (
                          <option key={realChapter.id} value={realChapter.id}>
                            {realChapter.title}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-text">
                      What Happens
                    </label>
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
                      placeholder="Key beats, conflict, or turning point in this chapter."
                    />
                  </div>
                </div>
              </div>
            ))
          )}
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

export function normalizeArcChapters(entry?: BibleEntry): ArcChapterPlan[] {
  return (entry?.arcChapters ?? []).map((chapter, index) => ({
    id: chapter.id || nanoid(10),
    title: decodeHtmlEntities(chapter.title || `Chapter ${index + 1}`),
    summary: chapter.summary ?? '',
    linkedChapterId: chapter.linkedChapterId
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
      (field) =>
        typeof field.value === 'string' && preferredLabels.has(field.label.trim().toLowerCase())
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
        summary: chapter.summary.trim(),
        linkedChapterId: chapter.linkedChapterId
      }))
      .filter((chapter) => chapter.title || chapter.summary || chapter.linkedChapterId),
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
