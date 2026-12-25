import type { JSONContent } from '@tiptap/core'
import type {
  BibleSearchHit,
  BookReplaceRequest,
  BookReplaceResponse,
  BookSearchRequest,
  BookSearchResponse,
  Chapter,
  ChapterSearchHit,
  SearchMatchSnippet
} from '@shared/types'
import { extractText } from '@shared/utils'
import { listBibleEntries } from './bible-storage'
import { listChapters, normalizeChapter } from './chapter-storage'
import { getChapterFilePath } from './path-utils'
import { fileExists, readJson, withFileLock, writeJsonAtomic } from './storage-engine'
import { computeChapterContentHash, createChapterSnapshot } from './version-history'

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
    const bodyMatchCount = collectMatches(extractText(chapter.content), regex, 'body', snippets)
    count += bodyMatchCount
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
        bodyMatchCount,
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
        count += collectMatches(
          `${arcChapter.title} ${arcChapter.summary}`,
          regex,
          'field',
          snippets
        )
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
  const trimmedQuery = request.query.trim()
  if (!trimmedQuery) {
    return { chaptersModified: 0, replacementsMade: 0, modifiedChapterIds: [] }
  }

  const regex = buildSearchRegex(trimmedQuery, {
    caseSensitive: request.caseSensitive,
    wholeWord: request.wholeWord
  })

  // Fail closed on unreadable chapters (e.g. EBUSY) so replacements never silently skip chapters.
  const chapterSummaries = await listChapters(storagePath, request.seriesId, request.bookId, {
    strict: true
  })
  const targetIds = request.chapterIds ? new Set(request.chapterIds) : undefined

  let chaptersModified = 0
  let replacementsMade = 0
  const modifiedChapterIds: string[] = []
  const checkpointIds: Record<string, string> = {}
  const failedChapters: Array<{ chapterId: string; title: string; error: string }> = []

  for (const summary of chapterSummaries) {
    if (targetIds && !targetIds.has(summary.id)) {
      continue
    }

    const chapterPath = getChapterFilePath(
      storagePath,
      summary.seriesId,
      summary.bookId,
      summary.id
    )

    try {
      // Acquire per-chapter lock before reading, snapshotting, replacing, and writing so concurrent saves are never lost.
      const outcome = await withFileLock(chapterPath, async () => {
        if (!(await fileExists(chapterPath))) {
          return { count: 0, snapshotId: undefined as string | undefined }
        }
        const freshChapter = normalizeChapter(await readJson<Chapter>(chapterPath))
        const { content: nextContent, count } = replaceInTipTapNode(
          freshChapter.content,
          regex,
          request.replacement
        )
        if (count === 0) {
          return { count: 0, snapshotId: undefined as string | undefined }
        }

        const snapshot = await createChapterSnapshot(storagePath, freshChapter, 'manual', {
          label: `Before replace "${trimmedQuery}" -> "${request.replacement}"`
        })
        if (!snapshot) {
          throw new Error('Failed to save pre-replace checkpoint')
        }

        const updated = normalizeChapter({
          ...freshChapter,
          content: nextContent,
          revision: (freshChapter.revision ?? 0) + 1,
          updatedAt: new Date().toISOString()
        })
        updated.contentHash = computeChapterContentHash(updated)
        await writeJsonAtomic(chapterPath, updated)
        return { count, snapshotId: snapshot.id }
      })

      if (outcome.count > 0) {
        chaptersModified += 1
        replacementsMade += outcome.count
        modifiedChapterIds.push(summary.id)
        if (outcome.snapshotId) {
          checkpointIds[summary.id] = outcome.snapshotId
        }
      }
    } catch (error) {
      failedChapters.push({
        chapterId: summary.id,
        title: summary.title,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  return {
    chaptersModified,
    replacementsMade,
    modifiedChapterIds,
    checkpointIds: Object.keys(checkpointIds).length > 0 ? checkpointIds : undefined,
    failedChapters: failedChapters.length > 0 ? failedChapters : undefined
  }
}

function replaceInTipTapNode(
  node: JSONContent,
  regex: RegExp,
  replacement: string
): { content: JSONContent; count: number } {
  let totalCount = 0

  const walk = (current: JSONContent): JSONContent => {
    if (!current.content || current.content.length === 0) {
      return current
    }

    // If this block contains inline text nodes, replace across formatting/mark boundaries cleanly.
    const hasInlineText = current.content.some((child) => child.type === 'text')
    if (hasInlineText) {
      const { children, count } = replaceAcrossInlineChildren(current.content, regex, replacement)
      totalCount += count
      return { ...current, content: children }
    }

    return {
      ...current,
      content: current.content.map((child) => walk(child))
    }
  }

  return {
    content: walk(node),
    count: totalCount
  }
}

function replaceAcrossInlineChildren(
  children: JSONContent[],
  regex: RegExp,
  replacement: string
): { children: JSONContent[]; count: number } {
  // Split children into contiguous runs of text nodes (separated by non-text inline nodes like hardBreak).
  const out: JSONContent[] = []
  let run: JSONContent[] = []
  let totalCount = 0

  const flushRun = (): void => {
    if (run.length === 0) {
      return
    }
    const texts = run.map((node) => node.text ?? '')
    const combined = texts.join('')
    regex.lastIndex = 0
    const matches: Array<{ start: number; end: number }> = []
    let m: RegExpExecArray | null
    while ((m = regex.exec(combined)) !== null) {
      if (m[0].length === 0) {
        regex.lastIndex += 1
        continue
      }
      matches.push({ start: m.index, end: m.index + m[0].length })
    }

    if (matches.length === 0) {
      out.push(...run)
      run = []
      return
    }

    totalCount += matches.length

    // Build character-to-node offsets and apply replacements from end to start preserving marks.
    const mutable = run.map((node) => ({ ...node, text: node.text ?? '' }))
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const { start, end } = matches[i]
      let cursor = 0
      let placedReplacement = false

      for (let idx = 0; idx < mutable.length; idx += 1) {
        const len = mutable[idx].text.length
        const segStart = cursor
        const segEnd = cursor + len
        cursor = segEnd

        if (segEnd <= start || segStart >= end) {
          continue
        }

        const localStart = Math.max(0, start - segStart)
        const localEnd = Math.min(len, end - segStart)
        const prefix = mutable[idx].text.slice(0, localStart)
        const suffix = mutable[idx].text.slice(localEnd)

        if (!placedReplacement) {
          mutable[idx].text = `${prefix}${replacement}${suffix}`
          placedReplacement = true
        } else {
          mutable[idx].text = `${prefix}${suffix}`
        }
      }
    }

    for (const node of mutable) {
      if (node.text.length > 0) {
        out.push(node)
      }
    }
    run = []
  }

  for (const child of children) {
    if (child.type === 'text' && typeof child.text === 'string') {
      run.push(child)
    } else {
      flushRun()
      out.push(child)
    }
  }
  flushRun()

  return { children: out, count: totalCount }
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
  // Unicode-aware word boundaries so accented characters (café, naïve) work properly.
  const pattern = options.wholeWord ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])` : escaped
  const flags = options.caseSensitive ? 'gu' : 'giu'
  return new RegExp(pattern, flags)
}
