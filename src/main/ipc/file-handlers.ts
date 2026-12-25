import type { IpcMain } from 'electron'
import type {
  AppSettings,
  BibleEntry,
  BookExportFormat,
  BookExportRequest,
  BookReplaceRequest,
  BookSearchRequest,
  Chapter,
  ChapterSaveInput,
  ChapterSaveResult,
  SetupStorageInput
} from '@shared/types'
import { exportBookToFile, pickExportOutputPath } from '../export/book-exporter'
import { replaceInBookChapters, searchBookWorkspace } from '../storage/book-search'
import { createBook, updateBook } from '../storage/book-storage'
import { listBibleEntries, saveBibleEntry, deleteBibleEntry } from '../storage/bible-storage'
import {
  createChapter,
  deleteChapter,
  getChapter,
  reorderChapters,
  restoreChapterFromSnapshot,
  saveChapterWithConflictCheck
} from '../storage/chapter-storage'
import {
  createChapterSnapshot,
  getChapterSnapshot,
  listChapterSnapshots
} from '../storage/version-history'
import { connectGoogleAccount } from '../google/oauth'
import { syncImportedGoogleDocs } from '../google/import-sync'
import { exportChapterToSourceGoogleDoc } from '../google/chapter-export'
import { listRecentSessions, recordWordsWritten } from '../storage/session-storage'
import { createSeries, updateSeries } from '../storage/series-storage'
import {
  initializeStorage,
  loadBootstrapContext,
  loadSettings,
  readBootstrapState,
  relocateWorkspace,
  resolveStoragePath,
  saveSettings,
  updateBootstrapState
} from '../storage/settings-storage'
import { detectGoogleDrive } from '../storage/drive-detector'
import { clearRecordedHealthIssues } from '../storage/storage-engine'
import { loadWorkspaceSnapshot } from '../storage/workspace-storage'

export function registerFileHandlers(ipcMain: IpcMain): void {
  ipcMain.handle('workspace:bootstrap', async () => {
    return loadBootstrapContext()
  })

  ipcMain.handle('workspace:load', async () => {
    const bootstrap = await readBootstrapState()
    const driveDetection = await detectGoogleDrive()
    const storagePath = await resolveStoragePath(bootstrap, driveDetection)

    if (!storagePath) {
      throw new Error('Storage path is not configured')
    }

    return loadWorkspaceSnapshot(storagePath, driveDetection)
  })

  ipcMain.handle('workspace:initialize', async (_event, input: SetupStorageInput) => {
    const settings = await initializeStorage(input)
    const driveDetection = await detectGoogleDrive()
    return loadWorkspaceSnapshot(settings.storagePath, driveDetection, { seedFolders: true })
  })

  ipcMain.handle('workspace:relocate', async (_event, input: SetupStorageInput) => {
    const settings = await relocateWorkspace(input)
    const driveDetection = await detectGoogleDrive()
    return loadWorkspaceSnapshot(settings.storagePath, driveDetection, { seedFolders: true })
  })

  ipcMain.handle('workspace:dismiss-warnings', async () => {
    clearRecordedHealthIssues()
  })

  ipcMain.handle('workspace:update-settings', async (_event, settings: AppSettings) => {
    const saved = await saveSettings(settings)
    await updateBootstrapState((bootstrap) => ({
      ...bootstrap,
      storagePathOverride: saved.storagePath,
      hasCompletedSetup: saved.hasCompletedSetup
    }))
    return saved
  })

  ipcMain.handle('series:create', async (_event, name: string, description?: string) => {
    const storagePath = await requireStoragePath()
    return createSeries(storagePath, { name, description })
  })

  ipcMain.handle('series:update', async (_event, series) => {
    const storagePath = await requireStoragePath()
    return updateSeries(storagePath, series)
  })

  ipcMain.handle('books:create', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return createBook(storagePath, input)
  })

  ipcMain.handle('books:update', async (_event, book) => {
    const storagePath = await requireStoragePath()
    return updateBook(storagePath, book)
  })

  ipcMain.handle('books:search', async (_event, input: BookSearchRequest) => {
    const storagePath = await requireStoragePath()
    return searchBookWorkspace(storagePath, input)
  })

  ipcMain.handle('books:replace', async (_event, input: BookReplaceRequest) => {
    const storagePath = await requireStoragePath()
    return replaceInBookChapters(storagePath, input)
  })

  ipcMain.handle('books:export', async (_event, input: BookExportRequest) => {
    const storagePath = await requireStoragePath()
    return exportBookToFile(storagePath, input)
  })

  ipcMain.handle(
    'books:pick-export-path',
    async (_event, input: { defaultFileName: string; format: BookExportFormat }) => {
      return pickExportOutputPath(input)
    }
  )

  ipcMain.handle('chapters:create', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return createChapter(storagePath, input)
  })

  ipcMain.handle(
    'chapters:delete',
    async (
      _event,
      input: {
        seriesId: string
        bookId: string
        chapterId: string
        unsavedCurrentChapter?: Chapter
      }
    ) => {
      const storagePath = await requireStoragePath()
      return deleteChapter(storagePath, input)
    }
  )

  ipcMain.handle(
    'chapters:reorder',
    async (_event, input: { seriesId: string; bookId: string; chapterOrder: string[] }) => {
      const storagePath = await requireStoragePath()
      return reorderChapters(storagePath, input)
    }
  )

  ipcMain.handle('chapters:get', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return getChapter(storagePath, input.seriesId, input.bookId, input.chapterId)
  })

  ipcMain.handle('chapters:save', async (_event, input: ChapterSaveInput): Promise<ChapterSaveResult> => {
    const storagePath = await requireStoragePath()
    const { saveResult, savedChapter, previousWordCount } = await saveChapterWithConflictCheck(
      storagePath,
      input
    )

    if (!saveResult.ok || !savedChapter) {
      return saveResult
    }

    const delta = Math.max(0, savedChapter.wordCount - previousWordCount)
    await recordWordsWritten(storagePath, {
      chapterId: savedChapter.id,
      bookId: savedChapter.bookId,
      seriesId: savedChapter.seriesId,
      wordsAdded: delta
    })

    const settings = await loadSettings(storagePath)
    if (settings) {
      try {
        await exportChapterToSourceGoogleDoc(savedChapter, settings)
      } catch (error) {
        console.error('Failed to export chapter to Google Doc', error)
        return {
          ...saveResult,
          warning: `Saved locally, but Google Docs export failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }

    return saveResult
  })

  ipcMain.handle('chapters:update', async (_event, chapter: Chapter) => {
    const storagePath = await requireStoragePath()
    const { saveResult, savedChapter, previousWordCount } = await saveChapterWithConflictCheck(
      storagePath,
      { chapter, force: true }
    )

    if (!saveResult.ok || !savedChapter) {
      throw new Error(saveResult.ok ? 'Failed to save chapter' : saveResult.conflict.message)
    }

    const delta = Math.max(0, savedChapter.wordCount - previousWordCount)
    await recordWordsWritten(storagePath, {
      chapterId: savedChapter.id,
      bookId: savedChapter.bookId,
      seriesId: savedChapter.seriesId,
      wordsAdded: delta
    })

    const settings = await loadSettings(storagePath)
    if (settings) {
      try {
        await exportChapterToSourceGoogleDoc(savedChapter, settings)
      } catch (error) {
        console.error('Failed to export chapter to Google Doc', error)
      }
    }

    return saveResult.summary
  })

  ipcMain.handle('chapters:history:list', async (_event, input: { chapterId: string }) => {
    const storagePath = await requireStoragePath()
    return listChapterSnapshots(storagePath, input.chapterId)
  })

  ipcMain.handle(
    'chapters:history:get',
    async (_event, input: { chapterId: string; snapshotId: string }) => {
      const storagePath = await requireStoragePath()
      return getChapterSnapshot(storagePath, input.chapterId, input.snapshotId)
    }
  )

  ipcMain.handle(
    'chapters:history:create-snapshot',
    async (
      _event,
      input: {
        seriesId: string
        bookId: string
        chapterId: string
        label?: string
        chapter?: Chapter
        reason?: 'manual' | 'conflict-local'
      }
    ) => {
      const storagePath = await requireStoragePath()
      const chapter =
        input.chapter ??
        (await getChapter(storagePath, input.seriesId, input.bookId, input.chapterId))
      const snapshot = await createChapterSnapshot(
        storagePath,
        chapter,
        input.reason ?? 'manual',
        {
          label: input.label
        }
      )
      if (!snapshot) {
        throw new Error('Failed to create chapter checkpoint')
      }
      return snapshot
    }
  )

  ipcMain.handle(
    'chapters:history:restore',
    async (
      _event,
      input: {
        seriesId: string
        bookId: string
        chapterId: string
        snapshotId: string
        unsavedCurrentChapter?: Chapter
      }
    ) => {
      const storagePath = await requireStoragePath()
      return restoreChapterFromSnapshot(storagePath, input)
    }
  )

  ipcMain.handle('bible:list', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return listBibleEntries({ storagePath, ...input })
  })

  ipcMain.handle('bible:save', async (_event, entry: BibleEntry) => {
    const storagePath = await requireStoragePath()
    return saveBibleEntry(storagePath, entry)
  })

  ipcMain.handle('bible:delete', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return deleteBibleEntry({ storagePath, ...input })
  })

  ipcMain.handle('sessions:recent', async (_event, limit?: number) => {
    const storagePath = await requireStoragePath()
    return listRecentSessions(storagePath, limit)
  })

  ipcMain.handle('google:status', async () => {
    const storagePath = await requireStoragePath()
    const settings = await loadSettings(storagePath)
    const googleAuth = settings?.googleAuth

    return {
      connected: Boolean(googleAuth?.connected),
      email: googleAuth?.email,
      clientConfigured: Boolean(googleAuth?.clientId)
    }
  })

  ipcMain.handle(
    'google:connect',
    async (_event, input: { clientId: string; clientSecret?: string }) => {
      const storagePath = await requireStoragePath()
      const settings = await loadSettings(storagePath)
      if (!settings) {
        throw new Error('Settings not found')
      }

      const googleAuth = await connectGoogleAccount(input)
      return saveSettings({
        ...settings,
        googleAuth
      })
    }
  )

  ipcMain.handle('google:sync-imports', async () => {
    const storagePath = await requireStoragePath()
    const settings = await loadSettings(storagePath)
    if (!settings) {
      throw new Error('Settings not found')
    }

    return syncImportedGoogleDocs(storagePath, settings)
  })

  ipcMain.handle('google:disconnect', async () => {
    const storagePath = await requireStoragePath()
    const settings = await loadSettings(storagePath)
    if (!settings) {
      throw new Error('Settings not found')
    }

    return saveSettings({
      ...settings,
      googleAuth: {
        ...settings.googleAuth,
        connected: false,
        accessToken: undefined,
        refreshToken: undefined,
        expiryDate: undefined,
        email: undefined,
        grantedScopes: undefined
      }
    })
  })
}

async function requireStoragePath(): Promise<string> {
  const bootstrap = await readBootstrapState()
  const driveDetection = await detectGoogleDrive()
  const storagePath = await resolveStoragePath(bootstrap, driveDetection)
  if (!storagePath) {
    throw new Error('Storage path is not configured')
  }

  return storagePath
}
