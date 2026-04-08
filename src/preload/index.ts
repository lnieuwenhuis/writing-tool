import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { api } from './api'

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('menuEvents', {
      onCommand: (callback: (command: string) => void) => {
        const handler = (_event: unknown, command: string) => callback(command)
        ipcRenderer.on('menu:save', () => callback('save'))
        ipcRenderer.on('menu:dashboard', () => callback('dashboard'))
        ipcRenderer.on('menu:toggle-bible', () => callback('toggle-bible'))
        ipcRenderer.on('menu:focus-mode', () => callback('focus-mode'))
        return () => {
          ipcRenderer.removeAllListeners('menu:save')
          ipcRenderer.removeAllListeners('menu:dashboard')
          ipcRenderer.removeAllListeners('menu:toggle-bible')
          ipcRenderer.removeAllListeners('menu:focus-mode')
          void handler
        }
      }
    })
  } catch (error) {
    console.error(error)
  }
} else {
  const targetWindow = window as unknown as typeof globalThis & {
    electron: typeof electronAPI
    api: typeof api
  }
  targetWindow.electron = electronAPI
  targetWindow.api = api
}
