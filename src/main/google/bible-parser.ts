import { createHash } from 'crypto'
import type { BibleEntry, BibleField, BibleScope } from '@shared/types'

type ParsedBibleEntry = Pick<
  BibleEntry,
  'id' | 'categoryId' | 'scope' | 'seriesId' | 'bookId' | 'name' | 'tags' | 'fields'
>

const CATEGORY_MAP = {
  series: [
    { match: ['character', 'characters', 'people'], categoryId: 'characters' },
    { match: ['location', 'locations', 'place', 'places'], categoryId: 'locations' },
    { match: ['world', 'magic', 'system', 'lore', 'factions'], categoryId: 'world' }
  ],
  book: [
    { match: ['arc', 'arcs'], categoryId: 'arcs' },
    { match: ['plot point', 'plot points', 'plot'], categoryId: 'plot-points' }
  ]
} satisfies Record<BibleScope, Array<{ match: string[]; categoryId: string }>>

export function parseBibleMarkdown(input: {
  markdown: string
  scope: BibleScope
  seriesId: string
  bookId?: string
  sourceDocId: string
  sourceName: string
}): ParsedBibleEntry[] {
  const lines = input.markdown.replace(/\r\n/g, '\n').split('\n')
  const entries: ParsedBibleEntry[] = []
  const defaultCategoryId = input.scope === 'series' ? 'world' : 'arcs'
  let currentCategoryId = defaultCategoryId
  let currentEntryName: string | undefined
  let currentHeadingLevel = 99
  let currentLines: string[] = []

  const flushEntry = (): void => {
    if (!currentEntryName) {
      return
    }

    const parsed = buildBibleFields(currentLines)
    entries.push({
      id: buildStableEntryId(input.sourceDocId, currentCategoryId, currentEntryName),
      categoryId: currentCategoryId,
      scope: input.scope,
      seriesId: input.seriesId,
      bookId: input.bookId,
      name: currentEntryName,
      tags: ['imported', 'google-doc', 'parsed-doc', `source-doc-id:${input.sourceDocId}`, ...parsed.tags],
      fields: parsed.fields
    })

    currentEntryName = undefined
    currentHeadingLevel = 99
    currentLines = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/)
    if (!headingMatch) {
      if (currentEntryName) {
        currentLines.push(line)
      }
      continue
    }

    const headingLevel = headingMatch[1].length
    const headingText = cleanInlineMarkdown(headingMatch[2])
    const mappedCategoryId = mapHeadingToCategory(input.scope, headingText)

    if (mappedCategoryId) {
      flushEntry()
      currentCategoryId = mappedCategoryId
      continue
    }

    if (!currentEntryName || headingLevel <= currentHeadingLevel) {
      flushEntry()
      currentEntryName = headingText
      currentHeadingLevel = headingLevel
      continue
    }

    currentLines.push(`${'#'.repeat(Math.max(1, headingLevel - currentHeadingLevel))} ${headingText}`)
  }

  flushEntry()

  if (entries.length === 0) {
    const parsed = buildBibleFields(lines)
    return [
      {
        id: buildStableEntryId(input.sourceDocId, defaultCategoryId, input.sourceName),
        categoryId: defaultCategoryId,
        scope: input.scope,
        seriesId: input.seriesId,
        bookId: input.bookId,
        name: input.sourceName,
        tags: ['imported', 'google-doc', 'parsed-doc', `source-doc-id:${input.sourceDocId}`, ...parsed.tags],
        fields: parsed.fields
      }
    ]
  }

  return entries
}

function mapHeadingToCategory(scope: BibleScope, headingText: string): string | undefined {
  const normalizedHeading = normalizeKey(headingText)
  return CATEGORY_MAP[scope].find((entry) => entry.match.some((token) => normalizedHeading.includes(token)))
    ?.categoryId
}

function buildBibleFields(lines: string[]): { fields: BibleField[]; tags: string[] } {
  const fields: BibleField[] = []
  const tags: string[] = []
  const notes: string[] = []
  let activeLabel: string | undefined
  let activeValue: string[] = []

  const flushField = (): void => {
    if (!activeLabel) {
      return
    }

    const normalizedLabel = normalizeKey(activeLabel)
    const joinedValue = activeValue.join('\n').trim()
    if (!joinedValue) {
      activeLabel = undefined
      activeValue = []
      return
    }

    if (normalizedLabel === 'tags' || normalizedLabel === 'tag') {
      tags.push(
        ...joinedValue
          .split(',')
          .map((tag) => cleanInlineMarkdown(tag))
          .filter(Boolean)
      )
    } else {
      fields.push({
        id: buildFieldId(activeLabel),
        label: activeLabel,
        type: 'text',
        value: joinedValue
      })
    }

    activeLabel = undefined
    activeValue = []
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      if (activeLabel) {
        activeValue.push('')
      } else if (notes.length > 0) {
        notes.push('')
      }
      continue
    }

    const labelMatch = line.match(/^[-*]?\s*([A-Za-z][A-Za-z0-9 &'()/-]{1,50}):\s*(.*)$/)
    if (labelMatch) {
      flushField()
      activeLabel = cleanInlineMarkdown(labelMatch[1])
      activeValue = labelMatch[2] ? [cleanInlineMarkdown(labelMatch[2])] : []
      continue
    }

    if (activeLabel) {
      activeValue.push(cleanInlineMarkdown(line.replace(/^[-*]\s+/, '')))
    } else {
      notes.push(cleanInlineMarkdown(line))
    }
  }

  flushField()

  const noteText = notes.join('\n').trim()
  if (noteText) {
    fields.unshift({
      id: 'notes',
      label: 'Notes',
      type: 'text',
      value: noteText
    })
  }

  if (fields.length === 0) {
    fields.push({
      id: 'notes',
      label: 'Notes',
      type: 'text',
      value: ''
    })
  }

  return {
    fields,
    tags: Array.from(new Set(tags))
  }
}

function buildStableEntryId(sourceDocId: string, categoryId: string, name: string): string {
  return createHash('sha1')
    .update(`${sourceDocId}|${categoryId}|${normalizeKey(name)}`)
    .digest('hex')
    .slice(0, 12)
}

function buildFieldId(label: string): string {
  return normalizeKey(label).replace(/[^a-z0-9]+/g, '-')
}

function cleanInlineMarkdown(value: string): string {
  return value
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}
