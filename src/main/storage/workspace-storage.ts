import type { DriveDetectionResult, WorkspaceSnapshot } from '@shared/types'
import { listBooks } from './book-storage'
import { listChapterSummaries } from './chapter-storage'
import { seedWorkspaceFromFolderStructure } from './folder-import'
import { listRecentSessions } from './session-storage'
import { listSeries } from './series-storage'
import { loadSettings } from './settings-storage'
import {
  directoryExists,
  getRecordedHealthIssues
} from './storage-engine'

const seededStoragePaths = new Set<string>()

export async function loadWorkspaceSnapshot(
  storagePath: string,
  driveDetection: DriveDetectionResult,
  options: { seedFolders?: boolean } = {}
): Promise<WorkspaceSnapshot> {
  if (!(await directoryExists(storagePath))) {
    throw new Error(`WORKSPACE_MISSING:${storagePath}`)
  }

  const settings = await loadSettings(storagePath)
  if (!settings) {
    throw new Error(`WORKSPACE_MISSING:${storagePath}`)
  }

  if (options.seedFolders || !seededStoragePaths.has(storagePath)) {
    seededStoragePaths.add(storagePath)
    await seedWorkspaceFromFolderStructure(storagePath)
  }

  const series = await listSeries(storagePath)
  const books = (
    await Promise.all(series.map((seriesEntry) => listBooks(storagePath, seriesEntry.id)))
  ).flat()
  const chapters = (
    await Promise.all(
      books.map((book) => listChapterSummaries(storagePath, book.seriesId, book.id))
    )
  ).flat()
  const recentSessions = await listRecentSessions(storagePath)
  const warnings = getRecordedHealthIssues()

  return {
    settings,
    series,
    books,
    chapters,
    driveDetection,
    recentSessions,
    warnings: warnings.length > 0 ? warnings : undefined
  }
}
