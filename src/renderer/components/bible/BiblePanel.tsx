import { useMemo, useState } from 'react'
import { CornerDownLeft, Eye, Plus, Search, Sparkles, Trash2, X } from 'lucide-react'
import type { BibleEntry } from '@shared/types'
import { extractText } from '@shared/utils'
import { Button, EmptyState, Input, Modal } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'
import { decodeHtmlEntities, formatFieldValue } from './BibleModals'

export function BiblePanel({ onClose }: { onClose?: () => void } = {}): JSX.Element {
  const series = useAppStore((state) => state.series)
  const books = useAppStore((state) => state.books)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const currentChapter = useAppStore((state) => state.currentChapter)
  const centerView = useAppStore((state) => state.centerView)
  const bibleEntries = useAppStore((state) => state.bibleEntries)
  const allBibleEntries = useAppStore((state) => state.allBibleEntries)
  const bibleScope = useAppStore((state) => state.bibleScope)
  const bibleCategoryId = useAppStore((state) => state.bibleCategoryId)
  const bibleSearchQuery = useAppStore((state) => state.bibleSearchQuery)
  const setBibleScope = useAppStore((state) => state.setBibleScope)
  const setBibleCategoryId = useAppStore((state) => state.setBibleCategoryId)
  const setBibleSearchQuery = useAppStore((state) => state.setBibleSearchQuery)
  const openBibleForm = useAppStore((state) => state.openBibleForm)
  const openBibleDetail = useAppStore((state) => state.openBibleDetail)
  const deleteBibleEntry = useAppStore((state) => state.deleteBibleEntry)
  const requestInsertIntoEditor = useAppStore((state) => state.requestInsertIntoEditor)

  const [showMentionedOnly, setShowMentionedOnly] = useState(false)
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState<BibleEntry | null>(null)

  const isEditingChapter = centerView.type === 'chapter' && Boolean(currentChapter)

  const categories = useMemo(() => {
    if (bibleScope === 'series') {
      return series.find((entry) => entry.id === selectedSeriesId)?.bibleCategories ?? []
    }

    return books.find((entry) => entry.id === selectedBookId)?.bibleCategories ?? []
  }, [bibleScope, books, selectedBookId, selectedSeriesId, series])

  const chapterPlainText = useMemo(
    () =>
      currentChapter
        ? `${currentChapter.title} ${extractText(currentChapter.content)}`.toLowerCase()
        : '',
    [currentChapter]
  )

  const mentionedEntries = useMemo(() => {
    if (!chapterPlainText) {
      return []
    }
    return allBibleEntries.filter((entry) => {
      const cleanName = decodeHtmlEntities(entry.name).trim().toLowerCase()
      return cleanName.length >= 2 && chapterPlainText.includes(cleanName)
    })
  }, [allBibleEntries, chapterPlainText])

  const filteredEntries = useMemo(() => {
    const query = bibleSearchQuery.trim().toLowerCase()
    const sourceList = showMentionedOnly && isEditingChapter ? mentionedEntries : bibleEntries

    return sourceList.filter((entry) => {
      if (!showMentionedOnly) {
        const inCategory = !bibleCategoryId || entry.categoryId === bibleCategoryId
        if (!inCategory) {
          return false
        }
      }

      if (!query) {
        return true
      }

      const haystack = [
        decodeHtmlEntities(entry.name),
        entry.tags.join(' '),
        entry.fields
          .map((field) => (Array.isArray(field.value) ? field.value.join(' ') : field.value))
          .join(' ')
      ]
        .join(' ')
        .toLowerCase()

      return haystack.includes(query)
    })
  }, [
    bibleCategoryId,
    bibleEntries,
    bibleSearchQuery,
    isEditingChapter,
    mentionedEntries,
    showMentionedOnly
  ])

  const canAddEntry = Boolean(
    selectedSeriesId && categories.length > 0 && (bibleScope === 'series' || selectedBookId)
  )

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border bg-panel">
      <div className="border-b border-border px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-text">Bible</div>
            <div className="mt-1 text-xs text-textMuted">Reference while you draft</div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="secondary"
              type="button"
              aria-label="Add bible entry"
              className="h-9 px-3"
              disabled={!canAddEntry}
              onClick={() => openBibleForm(null)}
            >
              <Plus className="mr-2 h-4 w-4" />
              Add
            </Button>
            {onClose ? (
              <Button
                variant="ghost"
                type="button"
                aria-label="Close Story Bible"
                className="h-9 px-2"
                onClick={onClose}
              >
                <X className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <Button
            variant={!showMentionedOnly && bibleScope === 'series' ? 'primary' : 'secondary'}
            type="button"
            className="flex-1"
            onClick={() => {
              setShowMentionedOnly(false)
              void setBibleScope('series')
            }}
          >
            Series
          </Button>
          <Button
            variant={!showMentionedOnly && bibleScope === 'book' ? 'primary' : 'secondary'}
            type="button"
            className="flex-1"
            onClick={() => {
              setShowMentionedOnly(false)
              void setBibleScope('book')
            }}
            disabled={!selectedBookId}
          >
            Book
          </Button>
        </div>

        {isEditingChapter ? (
          <button
            type="button"
            onClick={() => setShowMentionedOnly((current) => !current)}
            className={cn(
              'mt-3 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition',
              showMentionedOnly
                ? 'border-accent bg-accentMuted/40 text-accent'
                : 'border-border bg-panelAlt text-textMuted hover:text-text'
            )}
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Mentioned in this chapter
            </span>
            <span className="rounded-full bg-panel px-2 py-0.5 text-[11px]">
              {mentionedEntries.length}
            </span>
          </button>
        ) : null}

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-textMuted" />
          <Input
            value={bibleSearchQuery}
            onChange={(event) => setBibleSearchQuery(event.target.value)}
            placeholder="Search Story Bible..."
            className="pl-9"
            aria-label="Search bible entries"
          />
        </div>

        {!showMentionedOnly ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition',
                  bibleCategoryId === category.id
                    ? 'border-accent bg-accentMuted/40 text-accent'
                    : 'border-border bg-panelAlt text-textMuted'
                )}
                onClick={() => setBibleCategoryId(category.id)}
              >
                {category.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="panel-scroll space-y-3 px-4 py-4">
        {filteredEntries.length === 0 ? (
          <EmptyState
            title={showMentionedOnly ? 'No mentions detected yet' : 'No bible entries yet'}
            description={
              showMentionedOnly
                ? 'Mention a character, location, or item name in your prose to see quick-reference cards here.'
                : 'Add characters, locations, arcs, plot points, or world details here.'
            }
          />
        ) : (
          filteredEntries.map((entry) => {
            const displayName = decodeHtmlEntities(entry.name)
            return (
              <article
                key={entry.id}
                className="rounded-2xl border border-border bg-panelAlt p-4 transition hover:border-accent/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => openBibleDetail(entry)}
                      title={displayName}
                      className="block w-full truncate text-left text-sm font-semibold text-text hover:text-accent"
                    >
                      {displayName}
                    </button>
                    {entry.tags.length ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {entry.tags.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-border px-2 py-0.5 text-[11px] text-textMuted"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {isEditingChapter ? (
                      <Button
                        variant="ghost"
                        type="button"
                        className="h-8 px-2"
                        title={`Insert "${displayName}" into chapter`}
                        aria-label={`Insert ${displayName} into chapter`}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => requestInsertIntoEditor(displayName)}
                      >
                        <CornerDownLeft className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      type="button"
                      className="h-8 px-2"
                      title="Inspect details"
                      aria-label={`Inspect ${displayName}`}
                      onClick={() => openBibleDetail(entry)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      className="h-8 px-2"
                      onClick={() => openBibleForm(entry)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      aria-label={`Delete ${displayName}`}
                      className="h-8 px-2 text-danger hover:text-danger"
                      onClick={() => setConfirmDeleteEntry(entry)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 space-y-2.5 text-sm">
                  {entry.fields.slice(0, 3).map((field) => (
                    <div key={field.id}>
                      <div className="text-xs font-medium text-text">{field.label}</div>
                      <div className="mt-0.5 line-clamp-3 whitespace-pre-wrap text-xs text-textMuted">
                        {formatFieldValue(field)}
                      </div>
                    </div>
                  ))}
                  {entry.fields.length > 3 ? (
                    <button
                      type="button"
                      onClick={() => openBibleDetail(entry)}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      View all {entry.fields.length} fields
                    </button>
                  ) : null}
                </div>
              </article>
            )
          })
        )}
      </div>

      <Modal
        open={Boolean(confirmDeleteEntry)}
        title="Delete Bible Entry?"
        description="This permanently removes the entry from your Story Bible."
        onClose={() => setConfirmDeleteEntry(null)}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-textMuted">
            Delete{' '}
            <strong className="text-text">
              {confirmDeleteEntry ? decodeHtmlEntities(confirmDeleteEntry.name) : ''}
            </strong>
            ?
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
                  void deleteBibleEntry(confirmDeleteEntry.id)
                }
                setConfirmDeleteEntry(null)
              }}
            >
              Delete Entry
            </Button>
          </div>
        </div>
      </Modal>
    </aside>
  )
}
