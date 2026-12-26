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

export function attachWindowStatePersistence(window: BrowserWindow): {
  flushWindowState: () => Promise<void>
  resumeWindowStatePersistence: () => void
} {
  let saveTimer: NodeJS.Timeout | undefined
  let closing = false
  let inFlightPersist: Promise<void> = Promise.resolve()

  const persistSnapshot = (bounds: Electron.Rectangle, isMaximized: boolean): Promise<void> => {
    const next = inFlightPersist
      .catch(() => undefined)
      .then(() =>
        updateBootstrapState((bootstrap) => ({
          ...bootstrap,
          windowState: {
            ...bounds,
            isMaximized
          }
        })).then(
          () => undefined,
          () => undefined
        )
      )
    inFlightPersist = next
    return next
  }

  const persistNow = (): Promise<void> => {
    if (window.isDestroyed()) {
      return inFlightPersist
    }
    return persistSnapshot(window.getBounds(), window.isMaximized())
  }

  const scheduleSave = (): void => {
    if (closing) {
      return
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
    }

    saveTimer = setTimeout(() => {
      saveTimer = undefined
      if (!closing) {
        void persistNow()
      }
    }, 250)
  }

  window.on('resize', scheduleSave)
  window.on('move', scheduleSave)

  const flushWindowState = async (): Promise<void> => {
    closing = true
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    const flushPromise = persistNow()
    await Promise.race([
      flushPromise,
      new Promise<void>((resolveDelay) => setTimeout(resolveDelay, 1500))
    ])
  }

  const resumeWindowStatePersistence = (): void => {
    closing = false
  }

  return { flushWindowState, resumeWindowStatePersistence }
}
