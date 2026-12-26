import { ipcRenderer } from 'electron'
import type { RendererApi } from '@shared/types'

export const api: RendererApi = {
  workspace: {
    bootstrap: () => ipcRenderer.invoke('workspace:bootstrap'),
    load: () => ipcRenderer.invoke('workspace:load'),
    initialize: (input) => ipcRenderer.invoke('workspace:initialize', input),
    relocate: (input) => ipcRenderer.invoke('workspace:relocate', input),
    dismissWarnings: () => ipcRenderer.invoke('workspace:dismiss-warnings'),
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
    update: (book) => ipcRenderer.invoke('books:update', book),
    search: (input) => ipcRenderer.invoke('books:search', input),
    replace: (input) => ipcRenderer.invoke('books:replace', input),
    export: (input) => ipcRenderer.invoke('books:export', input),
    pickExportPath: (input) => ipcRenderer.invoke('books:pick-export-path', input)
  },
  chapters: {
    create: (input) => ipcRenderer.invoke('chapters:create', input),
    get: (input) => ipcRenderer.invoke('chapters:get', input),
    update: (chapter) => ipcRenderer.invoke('chapters:update', chapter),
    setStatus: (input) => ipcRenderer.invoke('chapters:set-status', input),
    save: (input) => ipcRenderer.invoke('chapters:save', input),
    delete: (input) => ipcRenderer.invoke('chapters:delete', input),
    reorder: (input) => ipcRenderer.invoke('chapters:reorder', input),
    history: {
      list: (input) => ipcRenderer.invoke('chapters:history:list', input),
      get: (input) => ipcRenderer.invoke('chapters:history:get', input),
      createSnapshot: (input) => ipcRenderer.invoke('chapters:history:create-snapshot', input),
      restore: (input) => ipcRenderer.invoke('chapters:history:restore', input)
    }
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
