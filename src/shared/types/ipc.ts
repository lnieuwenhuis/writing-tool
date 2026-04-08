import type { BibleEntry, BibleScope } from './bible'
import type { WordCountSession } from './progress'
import type { Book, Chapter, ChapterSummary, Series } from './series'
import type { AppSettings, DriveDetectionResult, LocalBootstrapState, SetupStorageInput } from './settings'

export interface WorkspaceSnapshot {
  settings: AppSettings
  series: Series[]
  books: Book[]
  chapters: ChapterSummary[]
  driveDetection: DriveDetectionResult
  recentSessions: WordCountSession[]
}

export interface BootstrapPayload {
  bootstrap: LocalBootstrapState
  driveDetection: DriveDetectionResult
  settings?: AppSettings
  setupCompleted: boolean
}

export interface BibleListRequest {
  scope: BibleScope
  seriesId: string
  bookId?: string
}

export interface GoogleDocsFile {
  id: string
  name: string
  modifiedTime?: string
  parents?: string[]
}

export interface GoogleStatus {
  connected: boolean
  email?: string
  clientConfigured: boolean
}

export interface GoogleImportSummary {
  chaptersImported: number
  bibleEntriesUpserted: number
  bibleEntriesRemoved: number
}

export interface RendererApi {
  workspace: {
    bootstrap(): Promise<BootstrapPayload>
    load(): Promise<WorkspaceSnapshot>
    initialize(input: SetupStorageInput): Promise<WorkspaceSnapshot>
    updateSettings(settings: AppSettings): Promise<AppSettings>
    pickFolder(defaultPath?: string): Promise<string | null>
    rerunSetup(): Promise<void>
    openExternal(url: string): Promise<void>
  }
  series: {
    create(name: string, description?: string): Promise<Series>
    update(series: Series): Promise<Series>
  }
  books: {
    create(input: { seriesId: string; title: string; description?: string; wordCountGoal?: number }): Promise<Book>
    update(book: Book): Promise<Book>
  }
  chapters: {
    create(input: { seriesId: string; bookId: string; title: string }): Promise<ChapterSummary>
    get(input: { seriesId: string; bookId: string; chapterId: string }): Promise<Chapter>
    update(chapter: Chapter): Promise<ChapterSummary>
  }
  bible: {
    list(input: BibleListRequest): Promise<BibleEntry[]>
    save(entry: BibleEntry): Promise<BibleEntry>
    delete(input: { scope: BibleScope; seriesId: string; bookId?: string; entryId: string }): Promise<void>
  }
  sessions: {
    recent(limit?: number): Promise<WordCountSession[]>
  }
  google: {
    status(): Promise<GoogleStatus>
    connect(input: { clientId: string; clientSecret?: string }): Promise<AppSettings>
    syncImports(): Promise<GoogleImportSummary>
    disconnect(): Promise<AppSettings>
  }
}
