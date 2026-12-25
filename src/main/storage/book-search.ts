import type { JSONContent } from '@tiptap/core'
import type {
  BibleSearchHit,
  BookReplaceRequest,
  BookReplaceResponse,
  BookSearchRequest,
  BookSearchResponse,
  ChapterSearchHit,
  SearchMatchSnippet
} from '@shared/types'
import { extractText } from '@shared/utils'
import { listBibleEntries } from './bible-storage'
import { listChapters, updateChapter } from './chapter-storage'
import { createChapterSnapshot } from './version-history'

const MAX_SNIPPETS_PER_HIT = 5
const SNIPPET_CONTEXT_CHARS = 48

export async function searchBookWorkspace(
  storagePath: string,
  request: BookSearchRequest
): Promise<BookSearchResponse> {
  const trimmedQuery = request.query.trim()
  if (!trimmedQuery) {
    return {
      query: '',
      totalMatches: 0,
      chapterHits: [],
      bibleHits: []
    }
  }

  const regex = buildSearchRegex(trimmedQuery, {
    caseSensitive: request.caseSensitive,
    wholeWord: request.wholeWord
  })

  const chapters = await listChapters(storagePath, request.seriesId, request.bookId)
  const chapterHits: ChapterSearchHit[] = []
  let totalMatches = 0

  for (const chapter of chapters) {
    const snippets: SearchMatchSnippet[] = []
    let count = 0

    count += collectMatches(chapter.title, regex, 'title', snippets)
    count += collectMatches(extractText(chapter.content), regex, 'body', snippets)
    if (chapter.notes) {
      count += collectMatches(chapter.notes, regex, 'notes', snippets)
    }
    for (const beat of chapter.sceneBeats ?? []) {
      if (beat.summary) {
        count += collectMatches(beat.summary, regex, 'beat', snippets)
      }
      if (beat.label) {
        count += collectMatches(beat.label, regex, 'beat', snippets)
      }
    }

    if (count > 0) {
      totalMatches += count
      chapterHits.push({
        kind: 'chapter',
        chapterId: chapter.id,
        bookId: chapter.bookId,
        seriesId: chapter.seriesId,
        title: chapter.title,
        status: chapter.status,
        matchCount: count,
        snippets
      })
    }
  }

  const bibleHits: BibleSearchHit[] = []
  if (request.includeBible !== false) {
    const [seriesEntries, bookEntries] = await Promise.all([
      listBibleEntries({ storagePath, scope: 'series', seriesId: request.seriesId }),
      listBibleEntries({
        storagePath,
        scope: 'book',
        seriesId: request.seriesId,
        bookId: request.bookId
      })
    ])

    for (const entry of [...seriesEntries, ...bookEntries]) {
      const snippets: SearchMatchSnippet[] = []
      let count = 0

      count += collectMatches(entry.name, regex, 'title', snippets)
      if (entry.tags.length > 0) {
        count += collectMatches(entry.tags.join(', '), regex, 'tag', snippets)
      }
      for (const field of entry.fields) {
        const text = Array.isArray(field.value) ? field.value.join(', ') : field.value
        count += collectMatches(text, regex, 'field', snippets)
      }
      for (const arcChapter of entry.arcChapters ?? []) {
        count += collectMatches(`${arcChapter.title} ${arcChapter.summary}`, regex, 'field', snippets)
      }

      if (count > 0) {
        totalMatches += count
        bibleHits.push({
          kind: 'bible',
          entryId: entry.id,
          scope: entry.scope,
          categoryId: entry.categoryId,
          name: entry.name,
          matchCount: count,
          snippets
        })
      }
    }
  }

  return {
    query: trimmedQuery,
    totalMatches,
    chapterHits,
    bibleHits
  }
}

export async function replaceInBookChapters(
  storagePath: string,
  request: BookReplaceRequest
): Promise<BookReplaceResponse> {
  const trimmedQuery = request.query
  if (!trimmedQuery) {
    return { chaptersModified: 0, replacementsMade: 0, modifiedChapterIds: [] }
  }

  const regex = buildSearchRegex(trimmedQuery, {
    caseSensitive: request.caseSensitive,
    wholeWord: request.wholeWord
  })

  const chapters = await listChapters(storagePath, request.seriesId, request.bookId)
  const targetIds = request.chapterIds ? new Set(request.chapterIds) : undefined

  let chaptersModified = 0
  let replacementsMade = 0
  const modifiedChapterIds: string[] = []

  for (const chapter of chapters) {
    if (targetIds && !targetIds.has(chapter.id)) {
      continue
    }

    const { content: nextContent, count } = replaceInTipTapNode(
      chapter.content,
      regex,
      request.replacement
    )

    if (count > 0) {
      // Save a pre-replace checkpoint so book-wide replace is always 100% reversible.
      await createChapterSnapshot(storagePath, chapter, 'manual', {
        label: `Before replace "${trimmedQuery}" -> "${request.replacement}"`
      })
      await updateChapter(storagePath, {
        ...chapter,
        content: nextContent
      })
      chaptersModified += 1
      replacementsMade += count
      modifiedChapterIds.push(chapter.id)
    }
  }

  return {
    chaptersModified,
    replacementsMade,
    modifiedChapterIds
  }
}

function replaceInTipTapNode(
  node: JSONContent,
  regex: RegExp,
  replacement: string
): { content: JSONContent; count: number } {
  let count = 0

  const walk = (current: JSONContent): JSONContent => {
    if (current.type === 'text' && typeof current.text === 'string') {
      regex.lastIndex = 0
      const matches = current.text.match(regex)
      if (!matches || matches.length === 0) {
        return current
      }
      count += matches.length
      regex.lastIndex = 0
      return {
        ...current,
        text: current.text.replace(regex, () => replacement)
      }
    }

    if (!current.content) {
      return current
    }

    const nextChildren = current.content.map((child) => walk(child))
    return {
      ...current,
      content: nextChildren
    }
  }

  return {
    content: walk(node),
    count
  }
}

function collectMatches(
  text: string,
  regex: RegExp,
  source: SearchMatchSnippet['source'],
  snippets: SearchMatchSnippet[]
): number {
  if (!text) {
    return 0
  }

  regex.lastIndex = 0
  let count = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(text)) !== null) {
    count += 1
    if (snippets.length < MAX_SNIPPETS_PER_HIT) {
      const start = match.index
      const end = start + match[0].length
      const beforeStart = Math.max(0, start - SNIPPET_CONTEXT_CHARS)
      const afterEnd = Math.min(text.length, end + SNIPPET_CONTEXT_CHARS)
      snippets.push({
        before: `${beforeStart > 0 ? '…' : ''}${text.slice(beforeStart, start)}`,
        match: match[0],
        after: `${text.slice(end, afterEnd)}${afterEnd < text.length ? '…' : ''}`,
        source
      })
    }

    if (match[0].length === 0) {
      regex.lastIndex += 1
    }
  }

  return count
}

export function buildSearchRegex(
  query: string,
  options: { caseSensitive?: boolean; wholeWord?: boolean } = {}
): RegExp {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = options.wholeWord ? `\\b${escaped}\\b` : escaped
  const flags = options.caseSensitive ? 'g' : 'gi'
  return new RegExp(pattern, flags)
}
