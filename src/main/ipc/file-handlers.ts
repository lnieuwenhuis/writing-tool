import type { IpcMain } from 'electron'
import type { ChapterSaveResult } from '@shared/types'
import { exportBookToFile, pickExportOutputPath } from '../export/book-exporter'
import {
  assertNonEmptyString,
  assertOptionalFiniteNumber,
  assertOptionalString,
  assertPlainObject,
  assertSafeIdArg,
  assertSafeIdArray,
  validateAppSettingsInput,
  validateBibleEntryInput,
  validateBibleScope,
  validateBookCreateInput,
  validateBookExportRequest,
  validateBookInput,
  validateBookReplaceRequest,
  validateBookSearchRequest,
  validateChapterInput,
  validateChapterSaveInput,
  validateChapterStatus,
  validateExportFormat,
  validateGoogleConnectInput,
  validateSeriesInput,
  validateSetupStorageInput
} from '../security/ipc-validation'
import { replaceInBookChapters, searchBookWorkspace } from '../storage/book-search'
import { createBook, updateBook } from '../storage/book-storage'
import { listBibleEntries, saveBibleEntry, deleteBibleEntry } from '../storage/bible-storage'
import {
  createChapter,
  deleteChapter,
  getChapter,
  patchChapterStatus,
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
import { clearGoogleTokens, stripGoogleSecrets } from '../google/secret-store'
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

  ipcMain.handle('workspace:initialize', async (_event, rawInput: unknown) => {
    const input = validateSetupStorageInput(rawInput)
    const settings = await initializeStorage(input)
    const driveDetection = await detectGoogleDrive()
    return loadWorkspaceSnapshot(settings.storagePath, driveDetection, { seedFolders: true })
  })

  ipcMain.handle('workspace:relocate', async (_event, rawInput: unknown) => {
    const input = validateSetupStorageInput(rawInput)
    const settings = await relocateWorkspace(input)
    const driveDetection = await detectGoogleDrive()
    return loadWorkspaceSnapshot(settings.storagePath, driveDetection, { seedFolders: true })
  })

  ipcMain.handle('workspace:dismiss-warnings', async () => {
    clearRecordedHealthIssues()
  })

  ipcMain.handle('workspace:update-settings', async (_event, rawSettings: unknown) => {
    const settings = validateAppSettingsInput(rawSettings)
    const saved = await saveSettings(settings)
    const bootstrap = await readBootstrapState()
    if (
      bootstrap.storagePathOverride !== saved.storagePath ||
      bootstrap.hasCompletedSetup !== saved.hasCompletedSetup
    ) {
      await updateBootstrapState((current) => ({
        ...current,
        storagePathOverride: saved.storagePath,
        hasCompletedSetup: saved.hasCompletedSetup
      }))
    }
    return saved
  })

  ipcMain.handle('series:create', async (_event, rawName: unknown, rawDescription?: unknown) => {
    const storagePath = await requireStoragePath()
    const name = assertNonEmptyString(rawName, 'series.name', 500)
    const description = assertOptionalString(rawDescription, 'series.description')
    return createSeries(storagePath, { name, description })
  })

  ipcMain.handle('series:update', async (_event, rawSeries: unknown) => {
    const storagePath = await requireStoragePath()
    const series = validateSeriesInput(rawSeries)
    return updateSeries(storagePath, series)
  })

  ipcMain.handle('books:create', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const input = validateBookCreateInput(rawInput)
    return createBook(storagePath, input)
  })

  ipcMain.handle('books:update', async (_event, rawBook: unknown) => {
    const storagePath = await requireStoragePath()
    const book = validateBookInput(rawBook)
    return updateBook(storagePath, book)
  })

  ipcMain.handle('books:search', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const input = validateBookSearchRequest(rawInput)
    return searchBookWorkspace(storagePath, input)
  })

  ipcMain.handle('books:replace', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const input = validateBookReplaceRequest(rawInput)
    return replaceInBookChapters(storagePath, input)
  })

  ipcMain.handle('books:export', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const input = validateBookExportRequest(rawInput)
    return exportBookToFile(storagePath, input)
  })

  ipcMain.handle('books:pick-export-path', async (_event, rawInput: unknown) => {
    const obj = assertPlainObject(rawInput, 'PickExportPathInput')
    const defaultFileName = assertNonEmptyString(obj.defaultFileName, 'defaultFileName', 300)
    const format = validateExportFormat(obj.format)
    return pickExportOutputPath({ defaultFileName, format })
  })

  ipcMain.handle('chapters:create', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterCreateInput')
    return createChapter(storagePath, {
      seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
      bookId: assertSafeIdArg(obj.bookId, 'bookId'),
      title: assertNonEmptyString(obj.title, 'title', 500)
    })
  })

  ipcMain.handle('chapters:delete', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterDeleteInput')
    return deleteChapter(storagePath, {
      seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
      bookId: assertSafeIdArg(obj.bookId, 'bookId'),
      chapterId: assertSafeIdArg(obj.chapterId, 'chapterId'),
      unsavedCurrentChapter:
        obj.unsavedCurrentChapter === undefined
          ? undefined
          : validateChapterInput(obj.unsavedCurrentChapter, 'unsavedCurrentChapter')
    })
  })

  ipcMain.handle('chapters:reorder', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterReorderInput')
    return reorderChapters(storagePath, {
      seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
      bookId: assertSafeIdArg(obj.bookId, 'bookId'),
      chapterOrder: assertSafeIdArray(obj.chapterOrder, 'chapterOrder')
    })
  })

  ipcMain.handle('chapters:get', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterGetInput')
    return getChapter(
      storagePath,
      assertSafeIdArg(obj.seriesId, 'seriesId'),
      assertSafeIdArg(obj.bookId, 'bookId'),
      assertSafeIdArg(obj.chapterId, 'chapterId')
    )
  })

  ipcMain.handle('chapters:set-status', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterSetStatusInput')
    return patchChapterStatus(storagePath, {
      seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
      bookId: assertSafeIdArg(obj.bookId, 'bookId'),
      chapterId: assertSafeIdArg(obj.chapterId, 'chapterId'),
      status: validateChapterStatus(obj.status)
    })
  })

  ipcMain.handle('chapters:save', async (_event, rawInput: unknown): Promise<ChapterSaveResult> => {
    const storagePath = await requireStoragePath()
    const input = validateChapterSaveInput(rawInput)
    const { saveResult, savedChapter, previousWordCount } = await saveChapterWithConflictCheck(
      storagePath,
      input
    )

    if (!saveResult.ok || !savedChapter) {
      return saveResult
    }

    const warnings: string[] = []
    if (saveResult.warning) {
      warnings.push(saveResult.warning)
    }

    // Bookkeeping & remote export happen AFTER local durability succeeded; never throw and mask a committed save.
    try {
      const delta = Math.max(0, savedChapter.wordCount - previousWordCount)
      await recordWordsWritten(storagePath, {
        chapterId: savedChapter.id,
        bookId: savedChapter.bookId,
        seriesId: savedChapter.seriesId,
        wordsAdded: delta
      })
    } catch (sessionError) {
      console.error('Failed to record writing session stats', sessionError)
      warnings.push(
        `Saved chapter, but writing session log failed: ${
          sessionError instanceof Error ? sessionError.message : String(sessionError)
        }`
      )
    }

    let effectiveSummary = saveResult.summary
    if (!input.skipRemoteExport) {
      try {
        const settings = await loadSettings(storagePath)
        if (settings) {
          const exportOutcome = await exportChapterToSourceGoogleDoc(
            storagePath,
            savedChapter,
            settings
          )
          if (exportOutcome.updatedSummary) {
            effectiveSummary = exportOutcome.updatedSummary
          }
        }
      } catch (error) {
        console.error('Failed to export chapter to Google Doc', error)
        warnings.push(
          `Saved locally, but Google Docs export failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    }

    return warnings.length > 0
      ? { ...saveResult, summary: effectiveSummary, warning: warnings.join(' | ') }
      : { ...saveResult, summary: effectiveSummary }
  })

  ipcMain.handle('chapters:update', async (_event, rawChapter: unknown) => {
    const storagePath = await requireStoragePath()
    const chapter = validateChapterInput(rawChapter)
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

    let effectiveSummary = saveResult.summary
    const settings = await loadSettings(storagePath)
    if (settings) {
      try {
        const exportOutcome = await exportChapterToSourceGoogleDoc(
          storagePath,
          savedChapter,
          settings
        )
        if (exportOutcome.updatedSummary) {
          effectiveSummary = exportOutcome.updatedSummary
        }
      } catch (error) {
        console.error('Failed to export chapter to Google Doc', error)
      }
    }

    return effectiveSummary
  })

  ipcMain.handle('chapters:history:list', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterHistoryListInput')
    return listChapterSnapshots(storagePath, assertSafeIdArg(obj.chapterId, 'chapterId'))
  })

  ipcMain.handle('chapters:history:get', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterHistoryGetInput')
    return getChapterSnapshot(
      storagePath,
      assertSafeIdArg(obj.chapterId, 'chapterId'),
      assertSafeIdArg(obj.snapshotId, 'snapshotId')
    )
  })

  ipcMain.handle('chapters:history:create-snapshot', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterSnapshotCreateInput')
    const seriesId = assertSafeIdArg(obj.seriesId, 'seriesId')
    const bookId = assertSafeIdArg(obj.bookId, 'bookId')
    const chapterId = assertSafeIdArg(obj.chapterId, 'chapterId')
    const label = assertOptionalString(obj.label, 'label', 300)
    const reason =
      obj.reason === undefined
        ? 'manual'
        : obj.reason === 'manual' || obj.reason === 'conflict-local'
          ? obj.reason
          : (() => {
              throw new Error(`Invalid snapshot reason: ${String(obj.reason)}`)
            })()
    const chapter =
      obj.chapter === undefined
        ? await getChapter(storagePath, seriesId, bookId, chapterId)
        : validateChapterInput(obj.chapter, 'chapter')

    const snapshot = await createChapterSnapshot(storagePath, chapter, reason, { label })
    if (!snapshot) {
      throw new Error('Failed to create chapter checkpoint')
    }
    return snapshot
  })

  ipcMain.handle('chapters:history:restore', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'ChapterHistoryRestoreInput')
    return restoreChapterFromSnapshot(storagePath, {
      seriesId: assertSafeIdArg(obj.seriesId, 'seriesId'),
      bookId: assertSafeIdArg(obj.bookId, 'bookId'),
      chapterId: assertSafeIdArg(obj.chapterId, 'chapterId'),
      snapshotId: assertSafeIdArg(obj.snapshotId, 'snapshotId'),
      unsavedCurrentChapter:
        obj.unsavedCurrentChapter === undefined
          ? undefined
          : validateChapterInput(obj.unsavedCurrentChapter, 'unsavedCurrentChapter')
    })
  })

  ipcMain.handle('bible:list', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'BibleListInput')
    const scope = validateBibleScope(obj.scope)
    const seriesId = assertSafeIdArg(obj.seriesId, 'seriesId')
    const bookId =
      scope === 'book'
        ? assertSafeIdArg(obj.bookId, 'bookId')
        : obj.bookId === undefined
          ? undefined
          : assertSafeIdArg(obj.bookId, 'bookId')
    return listBibleEntries({ storagePath, scope, seriesId, bookId })
  })

  ipcMain.handle('bible:save', async (_event, rawEntry: unknown) => {
    const storagePath = await requireStoragePath()
    const entry = validateBibleEntryInput(rawEntry)
    return saveBibleEntry(storagePath, entry)
  })

  ipcMain.handle('bible:delete', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const obj = assertPlainObject(rawInput, 'BibleDeleteInput')
    const scope = validateBibleScope(obj.scope)
    const seriesId = assertSafeIdArg(obj.seriesId, 'seriesId')
    const bookId =
      scope === 'book'
        ? assertSafeIdArg(obj.bookId, 'bookId')
        : obj.bookId === undefined
          ? undefined
          : assertSafeIdArg(obj.bookId, 'bookId')
    const entryId = assertSafeIdArg(obj.entryId, 'entryId')
    await deleteBibleEntry({ storagePath, scope, seriesId, bookId, entryId })
  })

  ipcMain.handle('sessions:recent', async (_event, rawLimit?: unknown) => {
    const storagePath = await requireStoragePath()
    const limit = assertOptionalFiniteNumber(rawLimit, 'limit', { min: 1, max: 3650 })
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

  ipcMain.handle('google:connect', async (_event, rawInput: unknown) => {
    const storagePath = await requireStoragePath()
    const input = validateGoogleConnectInput(rawInput)
    const settings = await loadSettings(storagePath)
    if (!settings) {
      throw new Error('Settings not found')
    }

    const googleAuth = await connectGoogleAccount(storagePath, input)
    return saveSettings(
      {
        ...settings,
        googleAuth
      },
      { skipLegacyMigration: true }
    )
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

    await clearGoogleTokens(storagePath)

    return saveSettings(
      {
        ...settings,
        googleAuth: stripGoogleSecrets({
          ...settings.googleAuth,
          connected: false,
          expiryDate: undefined,
          email: undefined,
          grantedScopes: undefined
        })
      },
      { skipLegacyMigration: true }
    )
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
