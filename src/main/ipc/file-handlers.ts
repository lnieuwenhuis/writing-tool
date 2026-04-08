import type { IpcMain } from 'electron'
import type { AppSettings, BibleEntry, Chapter } from '@shared/types'
import { createBook, updateBook } from '../storage/book-storage'
import { listBibleEntries, saveBibleEntry, deleteBibleEntry } from '../storage/bible-storage'
import { createChapter, getChapter, updateChapter } from '../storage/chapter-storage'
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
  resolveStoragePath,
  saveSettings,
  writeBootstrapState
} from '../storage/settings-storage'
import { detectGoogleDrive } from '../storage/drive-detector'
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

  ipcMain.handle('workspace:initialize', async (_event, input) => {
    const settings = await initializeStorage(input)
    const driveDetection = await detectGoogleDrive()
    return loadWorkspaceSnapshot(settings.storagePath, driveDetection)
  })

  ipcMain.handle('workspace:update-settings', async (_event, settings: AppSettings) => {
    const saved = await saveSettings(settings)
    const bootstrap = await readBootstrapState()
    await writeBootstrapState({
      ...bootstrap,
      storagePathOverride: settings.storagePath,
      hasCompletedSetup: settings.hasCompletedSetup
    })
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

  ipcMain.handle('chapters:create', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return createChapter(storagePath, input)
  })

  ipcMain.handle('chapters:get', async (_event, input) => {
    const storagePath = await requireStoragePath()
    return getChapter(storagePath, input.seriesId, input.bookId, input.chapterId)
  })

  ipcMain.handle('chapters:update', async (_event, chapter: Chapter) => {
    const storagePath = await requireStoragePath()
    const existing = await getChapter(storagePath, chapter.seriesId, chapter.bookId, chapter.id)
    const settings = await loadSettings(storagePath)
    const saved = await updateChapter(storagePath, chapter)
    const nextWordCount = chapter.wordCount
    const delta = Math.max(0, nextWordCount - existing.wordCount)

    await recordWordsWritten(storagePath, {
      chapterId: chapter.id,
      bookId: chapter.bookId,
      seriesId: chapter.seriesId,
      wordsAdded: delta
    })

    if (settings) {
      const savedChapter = await getChapter(storagePath, chapter.seriesId, chapter.bookId, chapter.id)
      try {
        await exportChapterToSourceGoogleDoc(savedChapter, settings)
      } catch (error) {
        console.error('Failed to export chapter to Google Doc', error)
      }
    }

    return saved
  })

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

  ipcMain.handle('google:connect', async (_event, input: { clientId: string; clientSecret?: string }) => {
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
  })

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
