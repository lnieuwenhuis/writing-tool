import type { BrowserWindow } from 'electron'
import { readBootstrapState, updateBootstrapState } from './storage/settings-storage'

export async function getSavedWindowState(): Promise<{
  width: number
  height: number
  x?: number
  y?: number
  isMaximized?: boolean
}> {
  const bootstrap = await readBootstrapState()
  return (
    bootstrap.windowState ?? {
      width: 1440,
      height: 900
    }
  )
}

export function attachWindowStatePersistence(window: BrowserWindow): void {
  let saveTimer: NodeJS.Timeout | undefined
  let closePersisted = false

  const persistNow = (): void => {
    if (window.isDestroyed()) {
      return
    }

    const bounds = window.getBounds()
    const isMaximized = window.isMaximized()
    void updateBootstrapState((bootstrap) => ({
      ...bootstrap,
      windowState: {
        ...bounds,
        isMaximized
      }
    })).catch(() => undefined)
  }

  const scheduleSave = (): void => {
    if (saveTimer) {
      clearTimeout(saveTimer)
    }

    saveTimer = setTimeout(() => {
      saveTimer = undefined
      persistNow()
    }, 250)
  }

  window.on('resize', scheduleSave)
  window.on('move', scheduleSave)
  window.on('close', () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    if (!closePersisted) {
      closePersisted = true
      persistNow()
    }
  })
}
