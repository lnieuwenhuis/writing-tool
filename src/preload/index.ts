import { contextBridge, ipcRenderer } from 'electron'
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

type FlushResult =
  | { ok: boolean; reason?: string; fallbackChapterJson?: string }
  | boolean
  | void

const lifecycleEvents = {
  onFlushBeforeClose: (callback: () => Promise<FlushResult> | FlushResult): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, request?: { attemptId?: number }): void => {
      const attemptId = request?.attemptId
      void Promise.resolve(callback())
        .then((result) => {
          if (result === false) {
            ipcRenderer.send('app:flush-complete', {
              attemptId,
              ok: false,
              reason: 'Your latest changes could not be saved.'
            })
            return
          }
          if (result && typeof result === 'object' && 'ok' in result) {
            ipcRenderer.send('app:flush-complete', { attemptId, ...result })
            return
          }
          ipcRenderer.send('app:flush-complete', { attemptId, ok: true })
        })
        .catch((error) => {
          ipcRenderer.send('app:flush-complete', {
            attemptId,
            ok: false,
            reason: error instanceof Error ? error.message : String(error)
          })
        })
    }

    ipcRenderer.on('app:flush-before-close', listener)
    return () => {
      ipcRenderer.removeListener('app:flush-before-close', listener)
    }
  }
}

if (!process.contextIsolated) {
  throw new Error('WritingTool requires Electron contextIsolation to be enabled')
}

contextBridge.exposeInMainWorld('api', api)
contextBridge.exposeInMainWorld('menuEvents', menuEvents)
contextBridge.exposeInMainWorld('lifecycleEvents', lifecycleEvents)
