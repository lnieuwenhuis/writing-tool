import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, Trash2 } from 'lucide-react'
import type { BibleEntry, BibleField, BibleFieldType } from '@shared/types'
import { Button, EmptyState, Input, Modal, Select, TextArea } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'

export function BiblePanel(): JSX.Element {
  const series = useAppStore((state) => state.series)
  const books = useAppStore((state) => state.books)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const bibleEntries = useAppStore((state) => state.bibleEntries)
  const bibleScope = useAppStore((state) => state.bibleScope)
  const bibleCategoryId = useAppStore((state) => state.bibleCategoryId)
  const bibleSearchQuery = useAppStore((state) => state.bibleSearchQuery)
  const bibleFormOpen = useAppStore((state) => state.bibleFormOpen)
  const bibleFormEntry = useAppStore((state) => state.bibleFormEntry)
  const setBibleScope = useAppStore((state) => state.setBibleScope)
  const setBibleCategoryId = useAppStore((state) => state.setBibleCategoryId)
  const setBibleSearchQuery = useAppStore((state) => state.setBibleSearchQuery)
  const openBibleForm = useAppStore((state) => state.openBibleForm)
  const closeBibleForm = useAppStore((state) => state.closeBibleForm)
  const saveBibleEntry = useAppStore((state) => state.saveBibleEntry)
  const deleteBibleEntry = useAppStore((state) => state.deleteBibleEntry)

  const categories = useMemo(() => {
    if (bibleScope === 'series') {
      return series.find((entry) => entry.id === selectedSeriesId)?.bibleCategories ?? []
    }

    return books.find((entry) => entry.id === selectedBookId)?.bibleCategories ?? []
  }, [bibleScope, books, selectedBookId, selectedSeriesId, series])

  const filteredEntries = useMemo(() => {
    const query = bibleSearchQuery.trim().toLowerCase()
    return bibleEntries.filter((entry) => {
      const inCategory = !bibleCategoryId || entry.categoryId === bibleCategoryId
      if (!inCategory) {
        return false
      }

      if (!query) {
        return true
      }

      const haystack = [
        entry.name,
        entry.tags.join(' '),
        entry.fields
          .map((field) => (Array.isArray(field.value) ? field.value.join(' ') : field.value))
          .join(' ')
      ]
        .join(' ')
        .toLowerCase()

      return haystack.includes(query)
    })
  }, [bibleCategoryId, bibleEntries, bibleSearchQuery])

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border bg-panel">
      <div className="border-b border-border px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-text">Bible</div>
            <div className="mt-1 text-xs text-textMuted">Reference while you draft</div>
          </div>
          <Button variant="secondary" className="h-9 px-3" onClick={() => openBibleForm(null)}>
            <Plus className="mr-2 h-4 w-4" />
            Add
          </Button>
        </div>

        <div className="mt-4 flex gap-2">
          <Button
            variant={bibleScope === 'series' ? 'primary' : 'secondary'}
            className="flex-1"
            onClick={() => void setBibleScope('series')}
          >
            Series
          </Button>
          <Button
            variant={bibleScope === 'book' ? 'primary' : 'secondary'}
            className="flex-1"
            onClick={() => void setBibleScope('book')}
            disabled={!selectedBookId}
          >
            Book
          </Button>
        </div>

        <div className="relative mt-4">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-textMuted" />
          <Input
            value={bibleSearchQuery}
            onChange={(event) => setBibleSearchQuery(event.target.value)}
            placeholder="Search characters, tags, world details..."
            className="pl-9"
          />
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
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
      </div>

      <div className="panel-scroll space-y-3 px-4 py-4">
        {filteredEntries.length === 0 ? (
          <EmptyState
            title="No bible entries yet"
            description="Add characters, locations, arcs, plot points, or world details here."
          />
        ) : (
          filteredEntries.map((entry) => (
            <article key={entry.id} className="rounded-2xl border border-border bg-panelAlt p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-text">{entry.name}</div>
                  {entry.tags.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {entry.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-border px-2 py-1 text-[11px] text-textMuted"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" className="h-8 px-2" onClick={() => openBibleForm(entry)}>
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

              <div className="mt-3 space-y-3 text-sm">
                {entry.fields.slice(0, 3).map((field) => (
                  <div key={field.id}>
                    <div className="font-medium text-text">{field.label}</div>
                    <div className="mt-1 line-clamp-3 whitespace-pre-wrap text-textMuted">
                      {Array.isArray(field.value) ? field.value.join(', ') : field.value}
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))
        )}
      </div>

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
    </aside>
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

  useEffect(() => {
    if (open) {
      setDraft(createDraftEntry(entry, categories[0]?.id, scope, selectedSeriesId, selectedBookId))
    }
  }, [categories, entry, open, scope, selectedBookId, selectedSeriesId])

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
            <label className="mb-2 block text-sm font-medium text-text">Name</label>
            <Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-text">Category</label>
            <Select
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
          <label className="mb-2 block text-sm font-medium text-text">Tags</label>
          <Input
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
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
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
  return (
    <div className="rounded-2xl border border-border bg-panelAlt p-4">
      <div className="grid gap-3 md:grid-cols-[1.2fr,0.8fr]">
        <Input value={field.label} onChange={(event) => onChange({ ...field, label: event.target.value })} />
        <Select
          value={field.type}
          onChange={(event) => onChange({ ...field, type: event.target.value as BibleFieldType })}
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
        <Button variant="ghost" onClick={onDelete}>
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
    return entry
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
