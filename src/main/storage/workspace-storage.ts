import type { WorkspaceSnapshot } from '@shared/types'
import type { DriveDetectionResult } from '@shared/types'
import { listBooks } from './book-storage'
import { listChapterSummaries } from './chapter-storage'
import { seedWorkspaceFromFolderStructure } from './folder-import'
import { listRecentSessions } from './session-storage'
import { listSeries } from './series-storage'
import { loadSettings } from './settings-storage'

export async function loadWorkspaceSnapshot(
  storagePath: string,
  driveDetection: DriveDetectionResult
): Promise<WorkspaceSnapshot> {
  const settings = await loadSettings(storagePath)
  if (!settings) {
    throw new Error('Settings file not found for workspace')
  }

  await seedWorkspaceFromFolderStructure(storagePath)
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

  return {
    settings,
    series,
    books,
    chapters,
    driveDetection,
    recentSessions
  }
}
