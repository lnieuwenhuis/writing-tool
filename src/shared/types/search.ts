import type { BibleScope, ChapterStatus } from './index'

export interface BookSearchRequest {
  seriesId: string
  bookId: string
  query: string
  caseSensitive?: boolean
  wholeWord?: boolean
  includeBible?: boolean
}

export interface SearchMatchSnippet {
  before: string
  match: string
  after: string
  source: 'title' | 'body' | 'notes' | 'beat' | 'field' | 'tag'
}

export interface ChapterSearchHit {
  kind: 'chapter'
  chapterId: string
  bookId: string
  seriesId: string
  title: string
  status: ChapterStatus
  matchCount: number
  bodyMatchCount?: number
  snippets: SearchMatchSnippet[]
}

export interface BibleSearchHit {
  kind: 'bible'
  entryId: string
  scope: BibleScope
  categoryId: string
  name: string
  matchCount: number
  snippets: SearchMatchSnippet[]
}

export interface BookSearchResponse {
  query: string
  totalMatches: number
  chapterHits: ChapterSearchHit[]
  bibleHits: BibleSearchHit[]
}

export interface BookReplaceRequest {
  seriesId: string
  bookId: string
  query: string
  replacement: string
  caseSensitive?: boolean
  wholeWord?: boolean
  chapterIds?: string[]
}

export interface BookReplaceResponse {
  chaptersModified: number
  replacementsMade: number
  modifiedChapterIds: string[]
  checkpointIds?: Record<string, string>
  failedChapters?: Array<{ chapterId: string; title: string; error: string }>
}
