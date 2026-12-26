import { useEffect, useRef } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { APP_NAME } from '@shared/app-metadata'
import { AppShell } from './components/layout/AppShell'
import { MissingWorkspaceView } from './components/setup/MissingWorkspaceView'
import { SetupWizard } from './components/setup/SetupWizard'
import { getChapterEditGeneration, setCloseFlushActive, useAppStore } from './stores/use-app-store'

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
  const setSearchModalOpen = useAppStore((state) => state.setSearchModalOpen)
  const setExportModalOpen = useAppStore((state) => state.setExportModalOpen)
  const openAdjacentChapter = useAppStore((state) => state.openAdjacentChapter)
  const dismissError = useAppStore((state) => state.dismissError)
  const dismissSaveWarning = useAppStore((state) => state.dismissSaveWarning)
  const dismissWorkspaceWarnings = useAppStore((state) => state.dismissWorkspaceWarnings)

  const lastCommandRef = useRef<{ name: string; at: number }>({ name: '', at: 0 })

  useEffect(() => {
    void bootstrapApp()
  }, [bootstrapApp])

  useEffect(() => {
    const unsubscribe = window.lifecycleEvents?.onFlushBeforeClose(async () => {
      setCloseFlushActive(true)
      try {
        for (let pass = 0; pass < 3; pass += 1) {
          const state = useAppStore.getState()
          if (!state.isChapterDirty || !state.currentChapter) {
            return { ok: true }
          }

          const editGenBefore = getChapterEditGeneration()

          if (state.chapterConflict) {
            try {
              await window.api.chapters.history.createSnapshot({
                seriesId: state.currentChapter.seriesId,
                bookId: state.currentChapter.bookId,
                chapterId: state.currentChapter.id,
                chapter: state.currentChapter,
                reason: 'conflict-local',
                label: 'Unsaved post-conflict draft (on close)'
              })
            } catch (error) {
              return {
                ok: false,
                reason:
                  error instanceof Error
                    ? `Failed to save conflict backup: ${error.message}`
                    : 'Failed to save conflict backup before closing.',
                fallbackChapterJson: JSON.stringify(state.currentChapter, null, 2)
              }
            }

            // Re-verify no new keystrokes arrived while writing the conflict backup.
            if (getChapterEditGeneration() === editGenBefore) {
              return { ok: true }
            }
            continue
          }

          const saved = await state.saveCurrentChapter({ skipRemoteExport: true })
          if (!saved) {
            const latest = useAppStore.getState()
            return {
              ok: false,
              reason:
                latest.saveError ||
                'Failed to save chapter to disk. Check folder permissions or free disk space.',
              fallbackChapterJson: latest.currentChapter
                ? JSON.stringify(latest.currentChapter, null, 2)
                : undefined
            }
          }

          const afterSave = useAppStore.getState()
          if (!afterSave.isChapterDirty && getChapterEditGeneration() === editGenBefore) {
            return { ok: true }
          }
        }

        const latest = useAppStore.getState()
        return {
          ok: false,
          reason: 'Edits were still being typed during close. Retry saving before closing.',
          fallbackChapterJson: latest.currentChapter
            ? JSON.stringify(latest.currentChapter, null, 2)
            : undefined
        }
      } finally {
        setCloseFlushActive(false)
      }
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
    // Deduplicate when both Electron menu accelerator and DOM keydown fire within 150ms.
    const runDeduped = (name: string, fn: () => void): void => {
      const now = Date.now()
      if (lastCommandRef.current.name === name && now - lastCommandRef.current.at < 150) {
        return
      }
      lastCommandRef.current = { name, at: now }
      fn()
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        const state = useAppStore.getState()
        // Never exit Focus Mode while any dialog (global or local) or the in-chapter Find bar is open.
        const hasBlockingOverlay = Boolean(
          document.querySelector('[role="dialog"], [data-find-bar="true"]')
        )
        if (!hasBlockingOverlay && state.settings?.focusModeEnabled) {
          event.preventDefault()
          void toggleFocusMode()
        }
        return
      }

      if (event.key === 'F11') {
        const hasDialog = Boolean(document.querySelector('[role="dialog"]'))
        if (!hasDialog) {
          event.preventDefault()
          runDeduped('focus-mode', () => void toggleFocusMode())
        }
        return
      }

      const modifier = event.metaKey || event.ctrlKey
      if (!modifier || event.altKey) {
        return
      }

      const key = event.key.toLowerCase()

      if (key === 's') {
        event.preventDefault()
        runDeduped('save', () => void saveCurrentChapter())
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault()
        runDeduped('new-chapter', () => void createChapter('New Chapter'))
      } else if (key === 'b' && event.shiftKey) {
        // Leave Cmd/Ctrl+B alone so TipTap Bold formatting works natively in the editor.
        event.preventDefault()
        runDeduped('toggle-bible', () => void toggleBiblePanel())
      } else if (key === 'd' && event.shiftKey) {
        event.preventDefault()
        runDeduped('dashboard', () => setCenterView({ type: 'dashboard' }))
      } else if (key === 'f' && event.shiftKey) {
        event.preventDefault()
        runDeduped('search-book', () => setSearchModalOpen(true))
      } else if (key === 'm' && event.shiftKey) {
        event.preventDefault()
        runDeduped('focus-mode', () => void toggleFocusMode())
      } else if (key === 'e' && event.shiftKey) {
        event.preventDefault()
        runDeduped('export-book', () => setExportModalOpen(true))
      } else if (event.key === '[') {
        event.preventDefault()
        runDeduped('prev-chapter', () => void openAdjacentChapter('prev'))
      } else if (event.key === ']') {
        event.preventDefault()
        runDeduped('next-chapter', () => void openAdjacentChapter('next'))
      }
    }

    window.addEventListener('keydown', onKeyDown)
    const unsubscribe = window.menuEvents?.onCommand((command) => {
      if (command === 'save') {
        runDeduped('save', () => void saveCurrentChapter())
      } else if (command === 'dashboard') {
        runDeduped('dashboard', () => setCenterView({ type: 'dashboard' }))
      } else if (command === 'toggle-bible') {
        runDeduped('toggle-bible', () => void toggleBiblePanel())
      } else if (command === 'focus-mode') {
        runDeduped('focus-mode', () => void toggleFocusMode())
      } else if (command === 'search-book') {
        runDeduped('search-book', () => setSearchModalOpen(true))
      } else if (command === 'export-book') {
        runDeduped('export-book', () => setExportModalOpen(true))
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
    setExportModalOpen,
    setSearchModalOpen,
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
