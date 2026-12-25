import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { api } from './api'

const menuEvents = {
  onCommand: (callback: (command: string) => void): (() => void) => {
    const onSave = (): void => callback('save')
    const onDashboard = (): void => callback('dashboard')
    const onToggleBible = (): void => callback('toggle-bible')
    const onFocusMode = (): void => callback('focus-mode')
    const onSearchBook = (): void => callback('search-book')
    const onExportBook = (): void => callback('export-book')

    ipcRenderer.on('menu:save', onSave)
    ipcRenderer.on('menu:dashboard', onDashboard)
    ipcRenderer.on('menu:toggle-bible', onToggleBible)
    ipcRenderer.on('menu:focus-mode', onFocusMode)
    ipcRenderer.on('menu:search-book', onSearchBook)
    ipcRenderer.on('menu:export-book', onExportBook)

    return () => {
      ipcRenderer.removeListener('menu:save', onSave)
      ipcRenderer.removeListener('menu:dashboard', onDashboard)
      ipcRenderer.removeListener('menu:toggle-bible', onToggleBible)
      ipcRenderer.removeListener('menu:focus-mode', onFocusMode)
      ipcRenderer.removeListener('menu:search-book', onSearchBook)
      ipcRenderer.removeListener('menu:export-book', onExportBook)
    }
  }
}

const lifecycleEvents = {
  onFlushBeforeClose: (callback: () => Promise<void> | void): (() => void) => {
    const listener = (): void => {
      void Promise.resolve(callback())
        .catch(() => undefined)
        .finally(() => {
          ipcRenderer.send('app:flush-complete')
        })
    }

    ipcRenderer.on('app:flush-before-close', listener)
    return () => {
      ipcRenderer.removeListener('app:flush-before-close', listener)
    }
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('menuEvents', menuEvents)
    contextBridge.exposeInMainWorld('lifecycleEvents', lifecycleEvents)
  } catch (error) {
    console.error(error)
  }
} else {
  const targetWindow = window as unknown as typeof globalThis & {
    electron: typeof electronAPI
    api: typeof api
    menuEvents: typeof menuEvents
    lifecycleEvents: typeof lifecycleEvents
  }
  targetWindow.electron = electronAPI
  targetWindow.api = api
  targetWindow.menuEvents = menuEvents
  targetWindow.lifecycleEvents = lifecycleEvents
}
