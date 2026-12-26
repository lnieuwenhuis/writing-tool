import type { BibleEntry, BibleScope } from './bible'
import type { BookExportFormat, BookExportRequest, BookExportResult } from './export'
import type {
  ChapterRestoreResult,
  ChapterSaveInput,
  ChapterSaveResult,
  ChapterSnapshot,
  ChapterSnapshotSummary,
  WorkspaceHealthIssue
} from './history'
import type { WordCountSession } from './progress'
import type {
  BookReplaceRequest,
  BookReplaceResponse,
  BookSearchRequest,
  BookSearchResponse
} from './search'
import type { Book, Chapter, ChapterStatus, ChapterSummary, Series } from './series'
import type {
  AppSettings,
  DriveDetectionResult,
  LocalBootstrapState,
  SetupStorageInput
} from './settings'

export interface WorkspaceSnapshot {
  settings: AppSettings
  series: Series[]
  books: Book[]
  chapters: ChapterSummary[]
  driveDetection: DriveDetectionResult
  recentSessions: WordCountSession[]
  warnings?: WorkspaceHealthIssue[]
}

export interface BootstrapPayload {
  bootstrap: LocalBootstrapState
  driveDetection: DriveDetectionResult
  settings?: AppSettings
  setupCompleted: boolean
  workspaceMissing?: boolean
  missingStoragePath?: string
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
  warnings?: string[]
}

export interface RendererApi {
  workspace: {
    bootstrap(): Promise<BootstrapPayload>
    load(): Promise<WorkspaceSnapshot>
    initialize(input: SetupStorageInput): Promise<WorkspaceSnapshot>
    relocate(input: SetupStorageInput): Promise<WorkspaceSnapshot>
    dismissWarnings(): Promise<void>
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
    create(input: {
      seriesId: string
      title: string
      description?: string
      wordCountGoal?: number
    }): Promise<Book>
    update(book: Book): Promise<Book>
    search(input: BookSearchRequest): Promise<BookSearchResponse>
    replace(input: BookReplaceRequest): Promise<BookReplaceResponse>
    export(input: BookExportRequest): Promise<BookExportResult>
    pickExportPath(input: {
      defaultFileName: string
      format: BookExportFormat
    }): Promise<string | null>
  }
  chapters: {
    create(input: { seriesId: string; bookId: string; title: string }): Promise<ChapterSummary>
    get(input: { seriesId: string; bookId: string; chapterId: string }): Promise<Chapter>
    update(chapter: Chapter): Promise<ChapterSummary>
    setStatus(input: {
      seriesId: string
      bookId: string
      chapterId: string
      status: ChapterStatus
    }): Promise<ChapterSummary>
    save(input: ChapterSaveInput): Promise<ChapterSaveResult>
    delete(input: {
      seriesId: string
      bookId: string
      chapterId: string
      unsavedCurrentChapter?: Chapter
    }): Promise<void>
    reorder(input: {
      seriesId: string
      bookId: string
      chapterOrder: string[]
    }): Promise<ChapterSummary[]>
    history: {
      list(input: {
        seriesId: string
        bookId: string
        chapterId: string
      }): Promise<ChapterSnapshotSummary[]>
      get(input: { chapterId: string; snapshotId: string }): Promise<ChapterSnapshot>
      createSnapshot(input: {
        seriesId: string
        bookId: string
        chapterId: string
        label?: string
        chapter?: Chapter
        reason?: 'manual' | 'conflict-local'
      }): Promise<ChapterSnapshotSummary>
      restore(input: {
        seriesId: string
        bookId: string
        chapterId: string
        snapshotId: string
        unsavedCurrentChapter?: Chapter
      }): Promise<ChapterRestoreResult>
    }
  }
  bible: {
    list(input: BibleListRequest): Promise<BibleEntry[]>
    save(entry: BibleEntry): Promise<BibleEntry>
    delete(input: {
      scope: BibleScope
      seriesId: string
      bookId?: string
      entryId: string
    }): Promise<void>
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
