import type { JSONContent } from '@tiptap/core'
import type { BibleCategory } from './bible'
import type { AppSettings } from './settings'
import type { ChapterStatus } from './series'

export const CHAPTER_STATUSES: ChapterStatus[] = ['planned', 'scenes', 'written', 'revised']

export const STATUS_LABELS: Record<ChapterStatus, string> = {
  planned: 'Planned',
  scenes: 'Scene Beats',
  written: 'Written',
  revised: 'Revised'
}

export const DEFAULT_SERIES_BIBLE_CATEGORIES: BibleCategory[] = [
  { id: 'characters', label: 'Characters', scope: 'series' },
  { id: 'locations', label: 'Locations', scope: 'series' },
  { id: 'world', label: 'World & Magic', scope: 'series' }
]

export const DEFAULT_BOOK_BIBLE_CATEGORIES: BibleCategory[] = [
  { id: 'arcs', label: 'Arcs', scope: 'book' },
  { id: 'plot-points', label: 'Plot Points', scope: 'book' }
]

export const EMPTY_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }]
}

export const BASE_APP_SETTINGS: Omit<AppSettings, 'storagePath'> = {
  theme: 'system',
  fontSize: 18,
  fontFamily: 'Inter, system-ui, sans-serif',
  autoSaveIntervalMs: 3000,
  dailyWordCountGoal: 1000,
  showRightPanel: true,
  rightPanelWidthPx: 360,
  leftSidebarWidthPx: 320,
  focusModeEnabled: false,
  hasCompletedSetup: false,
  googleAuth: {
    connected: false
  }
}
