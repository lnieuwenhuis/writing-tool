import type { RendererApi } from '@shared/types'

declare global {
  interface Window {
    api: RendererApi
    menuEvents: {
      onCommand: (callback: (command: string) => void) => () => void
    }
    lifecycleEvents: {
      onFlushBeforeClose: (callback: () => Promise<void> | void) => () => void
    }
  }
}
