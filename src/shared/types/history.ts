import type { Chapter, ChapterSummary } from './series'

export type SnapshotReason =
  | 'auto'
  | 'manual'
  | 'pre-restore'
  | 'pre-sync'
  | 'conflict-local'
  | 'conflict-remote'

export interface ChapterSnapshotSummary {
  id: string
  chapterId: string
  bookId: string
  seriesId: string
  createdAt: string
  reason: SnapshotReason
  label?: string
  wordCount: number
  title: string
  contentHash: string
}

export interface ChapterSnapshot extends ChapterSnapshotSummary {
  chapter: Chapter
}

export interface ChapterSaveConflict {
  code: 'CHAPTER_CONFLICT'
  message: string
  diskChapter: Chapter
  localSnapshotId?: string
  remoteSnapshotId?: string
}

export type ChapterSaveResult =
  | {
      ok: true
      summary: ChapterSummary
      warning?: string
    }
  | {
      ok: false
      conflict: ChapterSaveConflict
    }

export interface ChapterSaveInput {
  chapter: Chapter
  expectedUpdatedAt?: string
  expectedRevision?: number
  force?: boolean
}

export interface ChapterRestoreResult {
  chapter: Chapter
  summary: ChapterSummary
  preRestoreSnapshotId?: string
}

export interface WorkspaceHealthIssue {
  kind: 'corrupt-file' | 'sync-warning'
  path?: string
  backupPath?: string
  message: string
}
