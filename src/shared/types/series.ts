import type { JSONContent } from '@tiptap/core'
import type { BibleCategory } from './bible'

export type ChapterStatus = 'planned' | 'scenes' | 'written' | 'revised'

export interface Series {
  id: string
  name: string
  description: string
  createdAt: string
  updatedAt: string
  bookOrder: string[]
  bibleCategories: BibleCategory[]
}

export interface Book {
  id: string
  seriesId: string
  title: string
  subtitle?: string
  description: string
  createdAt: string
  updatedAt: string
  chapterOrder: string[]
  bibleCategories: BibleCategory[]
  wordCountGoal?: number
}

export type SceneBeatStatus = 'todo' | 'wip' | 'done'

export interface SceneBeat {
  id: string
  summary?: string
  status: SceneBeatStatus
  sceneDividerNodeId?: string
  label?: string
}

export interface Chapter {
  id: string
  bookId: string
  seriesId: string
  title: string
  status: ChapterStatus
  sortOrder: number
  createdAt: string
  updatedAt: string
  revision?: number
  contentHash?: string
  sceneBeats: SceneBeat[]
  content: JSONContent
  notes?: string
  wordCount: number
  wordCountGoal?: number
}

export type ChapterSummary = Omit<Chapter, 'content'>

export interface SeriesInput {
  name: string
  description?: string
}

export interface BookInput {
  seriesId: string
  title: string
  subtitle?: string
  description?: string
  wordCountGoal?: number
}

export interface ChapterInput {
  seriesId: string
  bookId: string
  title: string
}
