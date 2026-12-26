import { useMemo, useState } from 'react'
import { CornerDownLeft } from 'lucide-react'
import type { BibleEntry, BibleField, BibleFieldType } from '@shared/types'
import { useAppStore } from '@renderer/stores/use-app-store'
import { Button, Input, Modal, Select, TextArea } from '../common/ui'

export function BibleModals(): JSX.Element {
  const series = useAppStore((state) => state.series)
  const books = useAppStore((state) => state.books)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const currentChapter = useAppStore((state) => state.currentChapter)
  const centerView = useAppStore((state) => state.centerView)
  const bibleScope = useAppStore((state) => state.bibleScope)
  const bibleFormOpen = useAppStore((state) => state.bibleFormOpen)
  const bibleFormEntry = useAppStore((state) => state.bibleFormEntry)
  const bibleDetailEntry = useAppStore((state) => state.bibleDetailEntry)
  const openBibleForm = useAppStore((state) => state.openBibleForm)
  const closeBibleForm = useAppStore((state) => state.closeBibleForm)
  const openBibleDetail = useAppStore((state) => state.openBibleDetail)
  const saveBibleEntry = useAppStore((state) => state.saveBibleEntry)
  const requestInsertIntoEditor = useAppStore((state) => state.requestInsertIntoEditor)

  const isEditingChapter = centerView.type === 'chapter' && Boolean(currentChapter)

  // Always derive categories from the edited entry's own scope/seriesId/bookId when editing,
  // falling back to the panel's active scope when creating a new entry.
  const effectiveScope = bibleFormEntry?.scope ?? bibleScope
  const effectiveSeriesId = bibleFormEntry?.seriesId ?? selectedSeriesId
  const effectiveBookId =
    effectiveScope === 'book' ? (bibleFormEntry?.bookId ?? selectedBookId) : undefined

  const formCategories = useMemo(() => {
    if (effectiveScope === 'series') {
      return series.find((entry) => entry.id === effectiveSeriesId)?.bibleCategories ?? []
    }
    return books.find((entry) => entry.id === effectiveBookId)?.bibleCategories ?? []
  }, [books, effectiveBookId, effectiveScope, effectiveSeriesId, series])

  const detailCategoryLabel = useMemo(() => {
    if (!bibleDetailEntry) {
      return undefined
    }
    const list =
      bibleDetailEntry.scope === 'series'
        ? series.find((entry) => entry.id === bibleDetailEntry.seriesId)?.bibleCategories ?? []
        : books.find((entry) => entry.id === bibleDetailEntry.bookId)?.bibleCategories ?? []
    const matched = list.find((category) => category.id === bibleDetailEntry.categoryId)
    if (matched) {
      return matched.label
    }
    return bibleDetailEntry.categoryId.charAt(0).toUpperCase() + bibleDetailEntry.categoryId.slice(1)
  }, [bibleDetailEntry, books, series])

  return (
    <>
      <BibleEntryDetailModal
        entry={bibleDetailEntry ?? null}
        categoryLabel={detailCategoryLabel}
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
          categories={formCategories}
          scope={effectiveScope}
          selectedSeriesId={effectiveSeriesId}
          selectedBookId={effectiveBookId}
          onClose={closeBibleForm}
          onSave={async (entry) => {
            try {
              await saveBibleEntry(entry)
            } catch {
              // Store sets visible error banner.
            }
          }}
        />
      ) : null}
    </>
  )
}

function BibleEntryDetailModal({
  entry,
  categoryLabel,
  isEditingChapter,
  onClose,
  onEdit,
  onInsert
}: {
  entry: BibleEntry | null
  categoryLabel?: string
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
      description={`${entry.scope === 'series' ? 'Series' : 'Book'} Story Bible · ${categoryLabel ?? entry.categoryId}`}
      footer={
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
      }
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
      footer={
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
      }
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

export function formatFieldValue(field: BibleField): string {
  const raw = Array.isArray(field.value) ? field.value.join(', ') : field.value
  return decodeHtmlEntities(raw ?? '')
}

export function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) {
    return value
  }

  const parser = new DOMParser()
  return parser.parseFromString(value, 'text/html').documentElement.textContent ?? value
}
