import { ipcRenderer } from 'electron'
import type { RendererApi } from '@shared/types'

export const api: RendererApi = {
  workspace: {
    bootstrap: () => ipcRenderer.invoke('workspace:bootstrap'),
    load: () => ipcRenderer.invoke('workspace:load'),
    initialize: (input) => ipcRenderer.invoke('workspace:initialize', input),
    updateSettings: (settings) => ipcRenderer.invoke('workspace:update-settings', settings),
    pickFolder: (defaultPath) => ipcRenderer.invoke('workspace:pick-folder', defaultPath),
    rerunSetup: () => ipcRenderer.invoke('workspace:rerun-setup'),
    openExternal: (url) => ipcRenderer.invoke('workspace:open-external', url)
  },
  series: {
    create: (name, description) => ipcRenderer.invoke('series:create', name, description),
    update: (series) => ipcRenderer.invoke('series:update', series)
  },
  books: {
    create: (input) => ipcRenderer.invoke('books:create', input),
    update: (book) => ipcRenderer.invoke('books:update', book)
  },
  chapters: {
    create: (input) => ipcRenderer.invoke('chapters:create', input),
    get: (input) => ipcRenderer.invoke('chapters:get', input),
    update: (chapter) => ipcRenderer.invoke('chapters:update', chapter)
  },
  bible: {
    list: (input) => ipcRenderer.invoke('bible:list', input),
    save: (entry) => ipcRenderer.invoke('bible:save', entry),
    delete: (input) => ipcRenderer.invoke('bible:delete', input)
  },
  sessions: {
    recent: (limit) => ipcRenderer.invoke('sessions:recent', limit)
  },
  google: {
    status: () => ipcRenderer.invoke('google:status'),
    connect: (input) => ipcRenderer.invoke('google:connect', input),
    syncImports: () => ipcRenderer.invoke('google:sync-imports'),
    disconnect: () => ipcRenderer.invoke('google:disconnect')
  }
}
