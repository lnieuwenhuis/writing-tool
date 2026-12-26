import { app, dialog, shell, BrowserWindow, Menu, ipcMain, session } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { APP_COPYRIGHT, APP_NAME, APP_WEBSITE } from '@shared/app-metadata'
import { buildAppMenu } from './menu'
import { registerIpcHandlers } from './ipc/handlers'
import { isAllowedExternalUrl, isAllowedNavigationUrl } from './security/url-validation'
import { attachWindowStatePersistence, getSavedWindowState } from './window-state'
import icon from '../../resources/icon.png?asset'

const FLUSH_BEFORE_CLOSE_TIMEOUT_MS = 8000
let isAppQuitting = false

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ')

function buildDevCsp(rendererUrl: string): string {
  const origin = new URL(rendererUrl).origin
  const wsOrigin = origin.replace(/^http/i, 'ws')
  return [
    `default-src 'self' ${origin}`,
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${origin}`,
    `style-src 'self' 'unsafe-inline' ${origin}`,
    `img-src 'self' data: https: ${origin}`,
    `font-src 'self' data: ${origin}`,
    `connect-src 'self' ${origin} ${wsOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'"
  ].join('; ')
}

function configureContentSecurityPolicy(): void {
  const rendererDevUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  const cspHeader = rendererDevUrl ? buildDevCsp(rendererDevUrl) : PRODUCTION_CSP

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) }
    headers['Content-Security-Policy'] = [cspHeader]
    callback({ responseHeaders: headers })
  })
}

async function createWindow(): Promise<void> {
  const savedWindowState = await getSavedWindowState()
  const rendererDir = join(__dirname, '../renderer')
  const rendererDevUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined

  const mainWindow = new BrowserWindow({
    width: savedWindowState.width,
    height: savedWindowState.height,
    x: savedWindowState.x,
    y: savedWindowState.y,
    show: false,
    title: APP_NAME,
    autoHideMenuBar: false,
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  if (savedWindowState.isMaximized) {
    mainWindow.maximize()
  }

  let flushInProgress = false
  let readyToClose = false
  let flushAttemptSeq = 0
  let activeFlushAttemptId: number | null = null
  const { flushWindowState, resumeWindowStatePersistence } = attachWindowStatePersistence(mainWindow)

  mainWindow.on('close', (event) => {
    if (readyToClose || mainWindow.isDestroyed()) {
      return
    }

    if (flushInProgress) {
      event.preventDefault()
      return
    }

    event.preventDefault()
    flushInProgress = true

    let timeout: NodeJS.Timeout | undefined

    const cleanup = (): void => {
      if (timeout) {
        clearTimeout(timeout)
        timeout = undefined
      }
      activeFlushAttemptId = null
      ipcMain.removeListener('app:flush-complete', onFlushDone)
    }

    const finishClose = (): void => {
      if (readyToClose) {
        return
      }
      readyToClose = true
      flushInProgress = false
      cleanup()
      if (!mainWindow.isDestroyed()) {
        mainWindow.close()
      }
      if (isAppQuitting) {
        app.quit()
      }
    }

    const handleFlushFailure = async (
      reason: string,
      fallbackChapterJson?: string
    ): Promise<void> => {
      cleanup()
      if (mainWindow.isDestroyed()) {
        finishClose()
        return
      }

      const buttons = fallbackChapterJson
        ? ['Cancel Close', 'Retry Save', 'Save Copy...', 'Close Without Saving']
        : ['Cancel Close', 'Retry Save', 'Close Without Saving']

      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Unsaved Changes',
        message: 'WritingTool could not confirm that your latest chapter changes were saved.',
        detail: reason,
        buttons,
        defaultId: 0,
        cancelId: 0
      })

      if (choice.response === 1) {
        // Retry Save
        startFlush()
        return
      }

      if (fallbackChapterJson && choice.response === 2) {
        // Save Copy...
        const saveResult = await dialog.showSaveDialog(mainWindow, {
          title: 'Save Recovery Copy of Unsaved Chapter',
          defaultPath: 'unsaved-chapter-recovery.json',
          filters: [{ name: 'JSON Recovery File', extensions: ['json'] }]
        })
        if (!saveResult.canceled && saveResult.filePath) {
          try {
            await fs.writeFile(saveResult.filePath, fallbackChapterJson, 'utf-8')
          } catch (writeError) {
            dialog.showErrorBox(
              'Failed to Save Recovery Copy',
              writeError instanceof Error ? writeError.message : String(writeError)
            )
          }
        }
        flushInProgress = false
        isAppQuitting = false
        resumeWindowStatePersistence()
        return
      }

      const discardIndex = fallbackChapterJson ? 3 : 2
      if (choice.response === discardIndex) {
        finishClose()
        return
      }

      // Cancel Close
      flushInProgress = false
      isAppQuitting = false
      resumeWindowStatePersistence()
    }

    const onFlushDone = (
      replyEvent: Electron.IpcMainEvent,
      payload?: {
        attemptId?: number
        ok?: boolean
        reason?: string
        fallbackChapterJson?: string
      }
    ): void => {
      if (replyEvent.sender !== mainWindow.webContents) {
        return
      }
      // Correlate replies with the active flush attempt so delayed replies from a previous timed-out
      // or cancelled attempt can never close the window.
      if (activeFlushAttemptId === null || payload?.attemptId !== activeFlushAttemptId) {
        return
      }
      if (payload && payload.ok === false) {
        void handleFlushFailure(
          payload.reason || 'Saving failed before closing.',
          payload.fallbackChapterJson
        )
        return
      }
      finishClose()
    }

    const startFlush = (): void => {
      cleanup()
      const attemptId = ++flushAttemptSeq
      activeFlushAttemptId = attemptId

      // Persist window bounds BEFORE asking the renderer for its final chapter flush acknowledgment,
      // so once the renderer confirms all edits are saved the window closes immediately with zero gap.
      void flushWindowState()
        .catch(() => undefined)
        .finally(() => {
          if (activeFlushAttemptId !== attemptId || readyToClose) {
            return
          }
          timeout = setTimeout(() => {
            if (activeFlushAttemptId !== attemptId) {
              return
            }
            void handleFlushFailure(
              'Saving timed out before closing. Your latest edits may not be written to disk yet.'
            )
          }, FLUSH_BEFORE_CLOSE_TIMEOUT_MS)
          ipcMain.on('app:flush-complete', onFlushDone)

          if (!mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send('app:flush-before-close', { attemptId })
          } else {
            finishClose()
          }
        })
    }

    startFlush()
  })

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedNavigationUrl(targetUrl, { rendererDevUrl, rendererDir })) {
      event.preventDefault()
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isAllowedExternalUrl(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (rendererDevUrl) {
    mainWindow.loadURL(rendererDevUrl)
  } else {
    mainWindow.loadFile(join(rendererDir, 'index.html'))
  }

  Menu.setApplicationMenu(buildAppMenu(mainWindow))
}

app.whenReady().then(() => {
  app.setName(APP_NAME)
  electronApp.setAppUserModelId('com.larsnieuwenhuis.writingtool')
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    version: app.getVersion(),
    website: APP_WEBSITE,
    copyright: APP_COPYRIGHT
  })

  if (process.platform === 'darwin') {
    app.dock?.setIcon(icon)
  }

  configureContentSecurityPolicy()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  isAppQuitting = true
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
