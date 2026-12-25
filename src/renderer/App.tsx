import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { APP_NAME } from '@shared/app-metadata'
import { AppShell } from './components/layout/AppShell'
import { MissingWorkspaceView } from './components/setup/MissingWorkspaceView'
import { SetupWizard } from './components/setup/SetupWizard'
import { useAppStore } from './stores/use-app-store'

function App(): JSX.Element {
  const bootstrapping = useAppStore((state) => state.bootstrapping)
  const setupCompleted = useAppStore((state) => state.setupCompleted)
  const workspaceMissing = useAppStore((state) => state.workspaceMissing)
  const settings = useAppStore((state) => state.settings)
  const error = useAppStore((state) => state.error)
  const saveWarning = useAppStore((state) => state.saveWarning)
  const workspaceWarnings = useAppStore((state) => state.workspaceWarnings)
  const bootstrapApp = useAppStore((state) => state.bootstrapApp)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)
  const createChapter = useAppStore((state) => state.createChapter)
  const toggleBiblePanel = useAppStore((state) => state.toggleBiblePanel)
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode)
  const setCenterView = useAppStore((state) => state.setCenterView)
  const openAdjacentChapter = useAppStore((state) => state.openAdjacentChapter)
  const dismissError = useAppStore((state) => state.dismissError)
  const dismissSaveWarning = useAppStore((state) => state.dismissSaveWarning)
  const dismissWorkspaceWarnings = useAppStore((state) => state.dismissWorkspaceWarnings)

  useEffect(() => {
    void bootstrapApp()
  }, [bootstrapApp])

  useEffect(() => {
    const unsubscribe = window.lifecycleEvents?.onFlushBeforeClose(async () => {
      const state = useAppStore.getState()
      if (!state.isChapterDirty || !state.currentChapter) {
        return
      }

      if (state.chapterConflict) {
        // Never drop post-conflict edits on close: capture them into local version history.
        await window.api.chapters.history
          .createSnapshot({
            seriesId: state.currentChapter.seriesId,
            bookId: state.currentChapter.bookId,
            chapterId: state.currentChapter.id,
            chapter: state.currentChapter,
            reason: 'conflict-local',
            label: 'Unsaved post-conflict draft (on close)'
          })
          .catch(() => undefined)
        return
      }

      await state.saveCurrentChapter()
    })
    return () => {
      unsubscribe?.()
    }
  }, [])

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
    if (!setupCompleted || !settings || workspaceMissing) {
      return
    }

    const syncWorkspace = (): void => {
      const state = useAppStore.getState()
      if (document.visibilityState !== 'visible') {
        return
      }

      if (
        state.bootstrapping ||
        state.loadingWorkspace ||
        state.isChapterDirty ||
        state.saveState === 'saving' ||
        state.saveState === 'conflict'
      ) {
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
  }, [settings?.autoSaveIntervalMs, setupCompleted, workspaceMissing])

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

  if (workspaceMissing) {
    return <MissingWorkspaceView />
  }

  if (!setupCompleted || !settings) {
    return <SetupWizard />
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={dismissError}
            className="rounded-lg p-1 hover:bg-danger/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {saveWarning ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm text-warning"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{saveWarning}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss warning"
            onClick={dismissSaveWarning}
            className="rounded-lg p-1 hover:bg-warning/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {workspaceWarnings.length > 0 ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2 text-xs text-warning"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Workspace recovery notice: {workspaceWarnings[0].message}
              {workspaceWarnings.length > 1
                ? ` (+${workspaceWarnings.length - 1} more)`
                : ''}
            </span>
          </div>
          <button
            type="button"
            aria-label="Dismiss workspace warnings"
            onClick={dismissWorkspaceWarnings}
            className="rounded-lg p-1 hover:bg-warning/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        <AppShell />
      </div>
    </div>
  )
}

export default App
