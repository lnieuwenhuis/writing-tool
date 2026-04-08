import type { BrowserWindow } from 'electron'
import { readBootstrapState, writeBootstrapState } from './storage/settings-storage'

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

  const saveWindowState = (): void => {
    if (saveTimer) {
      clearTimeout(saveTimer)
    }

    saveTimer = setTimeout(async () => {
      const bounds = window.getBounds()
      const bootstrap = await readBootstrapState()
      await writeBootstrapState({
        ...bootstrap,
        windowState: {
          ...bounds,
          isMaximized: window.isMaximized()
        }
      })
    }, 250)
  }

  window.on('resize', saveWindowState)
  window.on('move', saveWindowState)
  window.on('close', saveWindowState)
}
