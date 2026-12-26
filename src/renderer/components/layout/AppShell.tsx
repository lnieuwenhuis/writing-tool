import { useEffect, useMemo, useRef, useState } from 'react'
import { BookMarked, Minimize2, PanelLeft } from 'lucide-react'
import { clamp } from '@shared/utils'
import { BibleModals } from '../bible/BibleModals'
import { BiblePanel } from '../bible/BiblePanel'
import { Button } from '../common/ui'
import { DashboardView } from '../dashboard/DashboardView'
import { ChapterEditor } from '../editor/ChapterEditor'
import { ExportBookModal } from '../export/ExportBookModal'
import { ArcPlannerView } from '../arc-planner/ArcPlannerView'
import { BookSearchModal } from '../search/BookSearchModal'
import { SettingsView } from '../settings/SettingsView'
import { LeftSidebar } from '../sidebar/LeftSidebar'
import { ResizableHandle } from './ResizableHandle'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'

const COMPACT_VIEWPORT_BREAKPOINT = 1200

export function AppShell(): JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const books = useAppStore((state) => state.books)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const centerView = useAppStore((state) => state.centerView)
  const currentChapter = useAppStore((state) => state.currentChapter)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const leftSidebarOpen = useAppStore((state) => state.leftSidebarOpen)
  const typewriterScroll = useAppStore((state) => state.typewriterScroll)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const toggleLeftSidebar = useAppStore((state) => state.toggleLeftSidebar)
  const toggleBiblePanel = useAppStore((state) => state.toggleBiblePanel)
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode)
  const toggleTypewriterScroll = useAppStore((state) => state.toggleTypewriterScroll)
  const [sidebarWidth, setSidebarWidth] = useState(settings?.leftSidebarWidthPx ?? 300)
  const [rightPanelWidth, setRightPanelWidth] = useState(settings?.rightPanelWidthPx ?? 340)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  )
  const [compactBibleOpen, setCompactBibleOpen] = useState(false)

  useEffect(() => {
    setSidebarWidth(settings?.leftSidebarWidthPx ?? 300)
    setRightPanelWidth(settings?.rightPanelWidthPx ?? 340)
  }, [settings?.leftSidebarWidthPx, settings?.rightPanelWidthPx])

  useEffect(() => {
    const onResize = (): void => {
      setViewportWidth(window.innerWidth)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const isCompactViewport = viewportWidth < COMPACT_VIEWPORT_BREAKPOINT
  const prevCompactRef = useRef(isCompactViewport)
  const prevShowRightRef = useRef(settings?.showRightPanel)

  // Collapse drawer cleanly when shrinking into compact width.
  useEffect(() => {
    if (isCompactViewport && !prevCompactRef.current) {
      setCompactBibleOpen(false)
    }
    prevCompactRef.current = isCompactViewport
  }, [isCompactViewport])

  // Keep Ctrl/Cmd+Shift+B responsive on compact viewports by mirroring showRightPanel toggles into the drawer.
  useEffect(() => {
    if (
      isCompactViewport &&
      prevShowRightRef.current !== undefined &&
      settings?.showRightPanel !== prevShowRightRef.current
    ) {
      setCompactBibleOpen((current) => !current)
    }
    prevShowRightRef.current = settings?.showRightPanel
  }, [isCompactViewport, settings?.showRightPanel])

  const effectiveSidebarWidth = isCompactViewport ? Math.min(sidebarWidth, 240) : sidebarWidth
  const showDockedLeft = !settings?.focusModeEnabled && leftSidebarOpen
  const showDockedRight =
    !settings?.focusModeEnabled && !isCompactViewport && Boolean(settings?.showRightPanel)
  const showOverlayRight = !settings?.focusModeEnabled && isCompactViewport && compactBibleOpen

  const gridTemplateColumns = useMemo(() => {
    if (settings?.focusModeEnabled) {
      return 'minmax(0, 1fr)'
    }

    const columns: string[] = []
    if (showDockedLeft) {
      columns.push(`minmax(200px, ${effectiveSidebarWidth}px)`)
    }
    columns.push('minmax(0, 1fr)')
    if (showDockedRight) {
      columns.push(`minmax(240px, ${rightPanelWidth}px)`)
    }
    return columns.join(' ')
  }, [
    effectiveSidebarWidth,
    rightPanelWidth,
    settings?.focusModeEnabled,
    showDockedLeft,
    showDockedRight
  ])

  if (!settings) {
    return <div className="h-full bg-bg" />
  }

  const todayStr = getLocalDate()
  const wordsToday =
    recentSessions.find((session) => session.date === todayStr)?.wordsWritten ?? 0
  const dailyGoal = Math.max(1, settings.dailyWordCountGoal)
  const goalPct = Math.min(100, Math.round((wordsToday / dailyGoal) * 100))
  const activeBook = books.find((book) => book.id === selectedBookId)
  const bibleVisible = isCompactViewport ? compactBibleOpen : settings.showRightPanel

  const handleToggleBible = (): void => {
    if (isCompactViewport) {
      setCompactBibleOpen((current) => !current)
    } else {
      void toggleBiblePanel()
    }
  }

  return (
    <div className="relative h-full overflow-hidden">
      <div className="app-grid" style={{ gridTemplateColumns }}>
        {showDockedLeft ? <LeftSidebar /> : null}

        <main className="flex min-h-0 min-w-0 flex-col bg-bg">
          {!settings.focusModeEnabled ? (
            <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border bg-panel/80 px-3 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  aria-label={leftSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
                  title={leftSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
                  onClick={toggleLeftSidebar}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 font-medium transition',
                    leftSidebarOpen
                      ? 'border-border bg-panelAlt text-text hover:border-accent/50'
                      : 'border-accent bg-accentMuted/40 text-accent'
                  )}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sidebar</span>
                </button>
                <span className="truncate text-textMuted">
                  {centerView.type === 'chapter' && currentChapter
                    ? `${activeBook ? `${activeBook.title} · ` : ''}${currentChapter.title}`
                    : centerView.type === 'arc-planner'
                      ? `${activeBook ? `${activeBook.title} · ` : ''}Arc Planner`
                      : centerView.type === 'settings'
                        ? 'Settings'
                        : activeBook
                          ? `${activeBook.title} · Dashboard`
                          : 'Dashboard'}
                </span>
              </div>
              <button
                type="button"
                aria-label={bibleVisible ? 'Hide Story Bible' : 'Show Story Bible'}
                title="Toggle Story Bible (Ctrl/Cmd+Shift+B)"
                onClick={handleToggleBible}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 font-medium transition',
                  bibleVisible
                    ? 'border-accent bg-accentMuted/40 text-accent'
                    : 'border-border bg-panelAlt text-text hover:border-accent/50'
                )}
              >
                <BookMarked className="h-3.5 w-3.5" />
                <span>Story Bible</span>
              </button>
            </div>
          ) : null}

          <div className="min-h-0 min-w-0 flex-1">
            {centerView.type === 'dashboard' ? <DashboardView /> : null}
            {centerView.type === 'chapter' ? <ChapterEditor /> : null}
            {centerView.type === 'arc-planner' ? (
              <ArcPlannerView bookId={centerView.bookId} />
            ) : null}
            {centerView.type === 'settings' ? <SettingsView /> : null}
          </div>
        </main>

        {showDockedRight ? <BiblePanel /> : null}
      </div>

      {showOverlayRight ? (
        <div className="fixed inset-0 z-30 flex justify-end bg-slate-950/40">
          <button
            type="button"
            aria-label="Close Story Bible overlay"
            className="flex-1 cursor-default"
            onClick={() => setCompactBibleOpen(false)}
          />
          <div className="relative h-full w-[340px] max-w-[90vw] shadow-2xl">
            <BiblePanel onClose={() => setCompactBibleOpen(false)} />
          </div>
        </div>
      ) : null}

      {showDockedLeft && !isCompactViewport ? (
        <ResizableHandle
          initialWidth={sidebarWidth}
          side="left"
          className="left-0"
          style={{ transform: `translateX(${sidebarWidth - 3}px)` }}
          onChange={(width) => setSidebarWidth(clamp(width, 240, 480))}
          onCommit={(width) => void updateSettings({ leftSidebarWidthPx: clamp(width, 240, 480) })}
        />
      ) : null}

      {showDockedRight ? (
        <ResizableHandle
          initialWidth={rightPanelWidth}
          side="right"
          className="right-0"
          style={{ transform: `translateX(-${rightPanelWidth - 3}px)` }}
          onChange={(width) => setRightPanelWidth(clamp(width, 300, 520))}
          onCommit={(width) => void updateSettings({ rightPanelWidthPx: clamp(width, 300, 520) })}
        />
      ) : null}

      {settings.focusModeEnabled ? (
        <div className="fixed right-6 top-4 z-40 flex items-center gap-2">
          {centerView.type === 'chapter' ? (
            <Button
              variant={typewriterScroll ? 'primary' : 'secondary'}
              type="button"
              className="h-9 shadow-panel"
              title="Keep active line centered vertically"
              onClick={toggleTypewriterScroll}
            >
              Typewriter
            </Button>
          ) : null}
          <Button
            variant="secondary"
            type="button"
            className="h-9 shadow-panel"
            onClick={() => void toggleFocusMode()}
          >
            <Minimize2 className="mr-2 h-4 w-4" />
            Exit Focus Mode
          </Button>
        </div>
      ) : null}

      {settings.focusModeEnabled && currentChapter ? (
        <div className="pointer-events-none fixed bottom-6 right-6 z-40 flex items-center gap-3 rounded-full border border-border bg-panel px-4 py-2 text-xs text-textMuted shadow-panel">
          <span className="font-medium text-text">
            {currentChapter.wordCount.toLocaleString()} words
          </span>
          <span>·</span>
          <span>
            Today: {wordsToday.toLocaleString()}/{dailyGoal.toLocaleString()} ({goalPct}%)
          </span>
        </div>
      ) : null}

      <BibleModals />
      <BookSearchModal />
      <ExportBookModal />
    </div>
  )
}

function getLocalDate(): string {
  const date = new Date()
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
}
