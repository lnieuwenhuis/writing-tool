import { useEffect } from 'react'
import { APP_NAME } from '@shared/app-metadata'
import { AppShell } from './components/layout/AppShell'
import { SetupWizard } from './components/setup/SetupWizard'
import { useAppStore } from './stores/use-app-store'

function App(): JSX.Element {
  const bootstrapping = useAppStore((state) => state.bootstrapping)
  const setupCompleted = useAppStore((state) => state.setupCompleted)
  const settings = useAppStore((state) => state.settings)
  const error = useAppStore((state) => state.error)
  const bootstrapApp = useAppStore((state) => state.bootstrapApp)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)
  const createChapter = useAppStore((state) => state.createChapter)
  const toggleBiblePanel = useAppStore((state) => state.toggleBiblePanel)
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode)
  const setCenterView = useAppStore((state) => state.setCenterView)
  const openAdjacentChapter = useAppStore((state) => state.openAdjacentChapter)

  useEffect(() => {
    void bootstrapApp()
  }, [bootstrapApp])

  useEffect(() => {
    if (!settings) {
      return
    }

    const root = document.documentElement
    root.style.setProperty('--font-family', settings.fontFamily)
    root.style.fontSize = `${settings.fontSize}px`

    if (settings.theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      const syncTheme = (): void => {
        root.classList.toggle('dark', mediaQuery.matches)
      }
      syncTheme()
      mediaQuery.addEventListener('change', syncTheme)
      return () => mediaQuery.removeEventListener('change', syncTheme)
    }

    root.classList.toggle('dark', settings.theme === 'dark')
    return undefined
  }, [settings])

  useEffect(() => {
    if (!setupCompleted || !settings) {
      return
    }

    const syncWorkspace = (): void => {
      const state = useAppStore.getState()
      if (document.visibilityState !== 'visible') {
        return
      }

      if (state.bootstrapping || state.loadingWorkspace || state.isChapterDirty || state.saveState === 'saving') {
        return
      }

      void state.loadWorkspace()
    }

    const intervalMs = Math.max(2000, settings.autoSaveIntervalMs)
    const intervalId = window.setInterval(syncWorkspace, intervalMs)
    window.addEventListener('focus', syncWorkspace)
    document.addEventListener('visibilitychange', syncWorkspace)

    return () => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', syncWorkspace)
      document.removeEventListener('visibilitychange', syncWorkspace)
    }
  }, [settings?.autoSaveIntervalMs, setupCompleted])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const modifier = event.metaKey || event.ctrlKey
      if (!modifier) {
        return
      }

      if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveCurrentChapter()
      }

      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        void createChapter('New Chapter')
      }

      if (event.key.toLowerCase() === 'b') {
        event.preventDefault()
        void toggleBiblePanel()
      }

      if (event.key.toLowerCase() === 'd') {
        event.preventDefault()
        setCenterView({ type: 'dashboard' })
      }

      if (event.key.toLowerCase() === 'f' && event.shiftKey) {
        event.preventDefault()
        void toggleFocusMode()
      }

      if (event.key === '[') {
        event.preventDefault()
        void openAdjacentChapter('prev')
      }

      if (event.key === ']') {
        event.preventDefault()
        void openAdjacentChapter('next')
      }
    }

    window.addEventListener('keydown', onKeyDown)
    const unsubscribe = window.menuEvents?.onCommand((command) => {
      if (command === 'save') {
        void saveCurrentChapter()
      }

      if (command === 'dashboard') {
        setCenterView({ type: 'dashboard' })
      }

      if (command === 'toggle-bible') {
        void toggleBiblePanel()
      }

      if (command === 'focus-mode') {
        void toggleFocusMode()
      }
    })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      unsubscribe?.()
    }
  }, [
    createChapter,
    openAdjacentChapter,
    saveCurrentChapter,
    setCenterView,
    toggleBiblePanel,
    toggleFocusMode
  ])

  if (bootstrapping) {
    return (
      <div className="flex h-full items-center justify-center bg-bg">
        <div className="rounded-2xl border border-border bg-panel px-6 py-5 text-sm text-textMuted shadow-panel">
          Loading {APP_NAME}...
        </div>
      </div>
    )
  }

  if (!setupCompleted || !settings) {
    return <SetupWizard />
  }

  return (
    <>
      {error ? (
        <div className="absolute inset-x-0 top-0 z-50 bg-danger/10 px-4 py-2 text-center text-sm text-danger">
          {error}
        </div>
      ) : null}
      <AppShell />
    </>
  )
}

export default App
