import { Menu, type BrowserWindow, shell } from 'electron'
import { APP_NAME } from '@shared/app-metadata'

export function buildAppMenu(mainWindow: BrowserWindow): Menu {
  const sendCommand = (channel: string): void => {
    if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send(channel)
    }
  }

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } as Electron.MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Save Chapter',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendCommand('menu:save')
        },
        {
          label: 'Export Book...',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => sendCommand('menu:export-book')
        },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Search Across Book...',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => sendCommand('menu:search-book')
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Dashboard',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => sendCommand('menu:dashboard')
        },
        {
          label: 'Toggle Story Bible',
          accelerator: 'CmdOrCtrl+Shift+B',
          click: () => sendCommand('menu:toggle-bible')
        },
        {
          label: 'Toggle Focus Mode',
          accelerator: 'CmdOrCtrl+Shift+M',
          click: () => sendCommand('menu:focus-mode')
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        {
          label: 'Toggle Full Screen',
          role: 'togglefullscreen',
          accelerator: process.platform === 'darwin' ? 'Ctrl+Cmd+F' : 'Alt+F11'
        }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Google Drive Download',
          click: async () => {
            await shell.openExternal('https://www.google.com/drive/download/')
          }
        }
      ]
    }
  ]

  return Menu.buildFromTemplate(template)
}
