import { app, shell, BrowserWindow, Menu, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { APP_COPYRIGHT, APP_NAME, APP_WEBSITE } from '@shared/app-metadata'
import { buildAppMenu } from './menu'
import { registerIpcHandlers } from './ipc/handlers'
import { attachWindowStatePersistence, getSavedWindowState } from './window-state'
import icon from '../../resources/icon.png?asset'

const FLUSH_BEFORE_CLOSE_TIMEOUT_MS = 3000
let isAppQuitting = false

async function createWindow(): Promise<void> {
  const savedWindowState = await getSavedWindowState()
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
      sandbox: false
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

    const onFlushDone = (replyEvent: Electron.IpcMainEvent): void => {
      if (replyEvent.sender !== mainWindow.webContents) {
        return
      }
      finishClose()
    }

    const finishClose = (): void => {
      if (readyToClose) {
        return
      }
      readyToClose = true
      flushInProgress = false
      clearTimeout(timeout)
      ipcMain.removeListener('app:flush-complete', onFlushDone)
      if (!mainWindow.isDestroyed()) {
        mainWindow.close()
      }
      if (isAppQuitting) {
        app.quit()
      }
    }

    const timeout = setTimeout(finishClose, FLUSH_BEFORE_CLOSE_TIMEOUT_MS)
    ipcMain.on('app:flush-complete', onFlushDone)

    if (!mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('app:flush-before-close')
    } else {
      finishClose()
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  Menu.setApplicationMenu(buildAppMenu(mainWindow))
  attachWindowStatePersistence(mainWindow)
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
