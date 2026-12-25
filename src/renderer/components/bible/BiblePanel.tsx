import { useMemo, useState } from 'react'
import { CornerDownLeft, Eye, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import type { BibleEntry, BibleField, BibleFieldType } from '@shared/types'
import { extractText } from '@shared/utils'
import { Button, EmptyState, Input, Modal, Select, TextArea } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'

export function BiblePanel(): JSX.Element {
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
  const bibleFormOpen = useAppStore((state) => state.bibleFormOpen)
  const bibleFormEntry = useAppStore((state) => state.bibleFormEntry)
  const bibleDetailEntry = useAppStore((state) => state.bibleDetailEntry)
  const setBibleScope = useAppStore((state) => state.setBibleScope)
  const setBibleCategoryId = useAppStore((state) => state.setBibleCategoryId)
  const setBibleSearchQuery = useAppStore((state) => state.setBibleSearchQuery)
  const openBibleForm = useAppStore((state) => state.openBibleForm)
  const closeBibleForm = useAppStore((state) => state.closeBibleForm)
  const openBibleDetail = useAppStore((state) => state.openBibleDetail)
  const saveBibleEntry = useAppStore((state) => state.saveBibleEntry)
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
      currentChapter ? `${currentChapter.title} ${extractText(currentChapter.content)}`.toLowerCase() : '',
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
          <Button
            variant="secondary"
            type="button"
            className="h-9 px-3"
            disabled={!canAddEntry}
            onClick={() => openBibleForm(null)}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add
          </Button>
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
            placeholder="Search characters, tags, world details..."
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
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openBibleDetail(entry)}
                      className="truncate text-left text-sm font-semibold text-text hover:text-accent"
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

      <BibleEntryDetailModal
        entry={bibleDetailEntry ?? null}
        isEditingChapter={isEditingChapter}
        onClose={() => openBibleDetail(null)}
        onEdit={(entry) => {
          openBibleDetail(null)
          openBibleForm(entry)
        }}
        onInsert={(name) => {
          requestInsertIntoEditor(name)
          openBibleDetail(null)
        }}
      />

      {bibleFormOpen ? (
        <BibleEntryModal
          open={bibleFormOpen}
          entry={bibleFormEntry ?? undefined}
          categories={categories}
          scope={bibleScope}
          selectedSeriesId={selectedSeriesId}
          selectedBookId={selectedBookId}
          onClose={closeBibleForm}
          onSave={async (entry) => {
            await saveBibleEntry(entry)
          }}
        />
      ) : null}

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

function BibleEntryDetailModal({
  entry,
  isEditingChapter,
  onClose,
  onEdit,
  onInsert
}: {
  entry: BibleEntry | null
  isEditingChapter: boolean
  onClose: () => void
  onEdit: (entry: BibleEntry) => void
  onInsert: (name: string) => void
}): JSX.Element | null {
  if (!entry) {
    return null
  }

  const displayName = decodeHtmlEntities(entry.name)

  return (
    <Modal
      open={Boolean(entry)}
      onClose={onClose}
      title={displayName}
      description={`${entry.scope === 'series' ? 'Series' : 'Book'} Story Bible · Category: ${entry.categoryId}`}
    >
      <div className="space-y-5">
        {entry.tags.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {entry.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-border bg-panelAlt px-3 py-1 text-xs text-textMuted"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}

        <div className="space-y-4">
          {entry.fields.map((field) => {
            const valueStr = formatFieldValue(field)
            const isSafeImageUrl =
              field.type === 'image-url' &&
              typeof field.value === 'string' &&
              /^https:\/\//i.test(field.value.trim())

            return (
              <div key={field.id} className="rounded-2xl border border-border bg-panelAlt p-4">
                <div className="text-xs font-semibold uppercase tracking-[0.15em] text-textMuted">
                  {field.label}
                </div>
                {isSafeImageUrl ? (
                  <img
                    src={(field.value as string).trim()}
                    alt={field.label}
                    className="mt-3 max-h-64 rounded-xl border border-border object-contain"
                  />
                ) : null}
                <div className="mt-2 whitespace-pre-wrap text-sm text-text">
                  {valueStr || '—'}
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex justify-end gap-2">
          {isEditingChapter ? (
            <Button variant="secondary" type="button" onClick={() => onInsert(displayName)}>
              <CornerDownLeft className="mr-2 h-4 w-4" />
              Insert Name
            </Button>
          ) : null}
          <Button type="button" onClick={() => onEdit(entry)}>
            Edit Entry
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function BibleEntryModal({
  open,
  entry,
  categories,
  scope,
  selectedSeriesId,
  selectedBookId,
  onClose,
  onSave
}: {
  open: boolean
  entry?: BibleEntry
  categories: { id: string; label: string }[]
  scope: 'series' | 'book'
  selectedSeriesId?: string
  selectedBookId?: string
  onClose: () => void
  onSave: (entry: BibleEntry) => Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState<BibleEntry>(() =>
    createDraftEntry(entry, categories[0]?.id, scope, selectedSeriesId, selectedBookId)
  )

  return (
    <Modal
      open={open}
      title={entry ? 'Edit Bible Entry' : 'New Bible Entry'}
      description="Organize series and book knowledge into searchable cards."
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="bible-name" className="mb-2 block text-sm font-medium text-text">
              Name
            </label>
            <Input
              id="bible-name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="bible-category" className="mb-2 block text-sm font-medium text-text">
              Category
            </label>
            <Select
              id="bible-category"
              value={draft.categoryId}
              onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label htmlFor="bible-tags" className="mb-2 block text-sm font-medium text-text">
            Tags
          </label>
          <Input
            id="bible-tags"
            value={draft.tags.join(', ')}
            onChange={(event) =>
              setDraft({
                ...draft,
                tags: event.target.value
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean)
              })
            }
            placeholder="hero, ally, city"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-text">Fields</div>
            <Button
              variant="secondary"
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  fields: [
                    ...draft.fields,
                    {
                      id: crypto.randomUUID(),
                      label: 'New Field',
                      type: 'text',
                      value: ''
                    }
                  ]
                })
              }
            >
              Add Field
            </Button>
          </div>

          {draft.fields.map((field) => (
            <FieldEditor
              key={field.id}
              field={field}
              onChange={(nextField) =>
                setDraft({
                  ...draft,
                  fields: draft.fields.map((entryField) =>
                    entryField.id === nextField.id ? nextField : entryField
                  )
                })
              }
              onDelete={() =>
                setDraft({
                  ...draft,
                  fields: draft.fields.filter((entryField) => entryField.id !== field.id)
                })
              }
            />
          ))}
        </div>

        <div className="flex justify-end gap-3">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void onSave(draft)}
            disabled={!draft.name.trim() || !draft.categoryId || !draft.seriesId}
          >
            Save Entry
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function FieldEditor({
  field,
  onChange,
  onDelete
}: {
  field: BibleField
  onChange: (field: BibleField) => void
  onDelete: () => void
}): JSX.Element {
  const handleTypeChange = (nextType: BibleFieldType): void => {
    let nextValue: string | string[] = field.value
    if (nextType === 'tags' && !Array.isArray(field.value)) {
      nextValue = String(field.value)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    } else if (nextType !== 'tags' && Array.isArray(field.value)) {
      nextValue = field.value.join(', ')
    }
    onChange({ ...field, type: nextType, value: nextValue })
  }

  return (
    <div className="rounded-2xl border border-border bg-panelAlt p-4">
      <div className="grid gap-3 md:grid-cols-[1.2fr,0.8fr]">
        <Input
          aria-label="Field label"
          value={field.label}
          onChange={(event) => onChange({ ...field, label: event.target.value })}
        />
        <Select
          aria-label="Field type"
          value={field.type}
          onChange={(event) => handleTypeChange(event.target.value as BibleFieldType)}
        >
          <option value="text">Text</option>
          <option value="richtext">Rich Text</option>
          <option value="tags">Tags</option>
          <option value="image-url">Image URL</option>
        </Select>
      </div>

      <div className="mt-3">
        {field.type === 'tags' ? (
          <Input
            value={Array.isArray(field.value) ? field.value.join(', ') : ''}
            onChange={(event) =>
              onChange({
                ...field,
                value: event.target.value
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean)
              })
            }
          />
        ) : field.type === 'image-url' ? (
          <Input
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={(event) => onChange({ ...field, value: event.target.value })}
            placeholder="https://..."
          />
        ) : (
          <TextArea
            rows={field.type === 'richtext' ? 6 : 4}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={(event) => onChange({ ...field, value: event.target.value })}
          />
        )}
      </div>

      <div className="mt-3 flex justify-end">
        <Button variant="ghost" type="button" onClick={onDelete}>
          Remove
        </Button>
      </div>
    </div>
  )
}

function createDraftEntry(
  entry: BibleEntry | undefined,
  fallbackCategoryId: string | undefined,
  scope: 'series' | 'book',
  selectedSeriesId?: string,
  selectedBookId?: string
): BibleEntry {
  if (entry) {
    return {
      ...entry,
      name: decodeHtmlEntities(entry.name)
    }
  }

  return {
    id: '',
    categoryId: fallbackCategoryId ?? '',
    scope,
    seriesId: selectedSeriesId ?? '',
    bookId: scope === 'book' ? selectedBookId : undefined,
    name: '',
    tags: [],
    fields: [
      {
        id: crypto.randomUUID(),
        label: 'Details',
        type: 'text',
        value: ''
      }
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
}

function formatFieldValue(field: BibleField): string {
  const raw = Array.isArray(field.value) ? field.value.join(', ') : field.value
  return decodeHtmlEntities(raw ?? '')
}

function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) {
    return value
  }

  const parser = new DOMParser()
  return parser.parseFromString(value, 'text/html').documentElement.textContent ?? value
}
