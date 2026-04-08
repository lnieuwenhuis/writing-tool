import { app, shell, BrowserWindow, Menu } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { APP_COPYRIGHT, APP_NAME, APP_WEBSITE } from '@shared/app-metadata'
import { buildAppMenu } from './menu'
import { registerIpcHandlers } from './ipc/handlers'
import { attachWindowStatePersistence, getSavedWindowState } from './window-state'
import icon from '../../resources/icon.png?asset'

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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
