import { useEffect, useMemo, useState } from 'react'
import { Minimize2 } from 'lucide-react'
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

export function AppShell(): JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const centerView = useAppStore((state) => state.centerView)
  const currentChapter = useAppStore((state) => state.currentChapter)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode)
  const [sidebarWidth, setSidebarWidth] = useState(settings?.leftSidebarWidthPx ?? 320)
  const [rightPanelWidth, setRightPanelWidth] = useState(settings?.rightPanelWidthPx ?? 360)

  useEffect(() => {
    setSidebarWidth(settings?.leftSidebarWidthPx ?? 320)
    setRightPanelWidth(settings?.rightPanelWidthPx ?? 360)
  }, [settings?.leftSidebarWidthPx, settings?.rightPanelWidthPx])

  const gridTemplateColumns = useMemo(() => {
    if (settings?.focusModeEnabled) {
      return 'minmax(0, 1fr)'
    }

    if (settings?.showRightPanel) {
      return `minmax(220px, ${sidebarWidth}px) minmax(320px, 1fr) minmax(240px, ${rightPanelWidth}px)`
    }

    return `minmax(220px, ${sidebarWidth}px) minmax(320px, 1fr)`
  }, [rightPanelWidth, settings?.focusModeEnabled, settings?.showRightPanel, sidebarWidth])

  if (!settings) {
    return <div className="h-full bg-bg" />
  }

  const todayStr = getLocalDate()
  const wordsToday =
    recentSessions.find((session) => session.date === todayStr)?.wordsWritten ?? 0
  const dailyGoal = Math.max(1, settings.dailyWordCountGoal)
  const goalPct = Math.min(100, Math.round((wordsToday / dailyGoal) * 100))

  return (
    <div className="relative h-full">
      <div className="app-grid" style={{ gridTemplateColumns }}>
        {!settings.focusModeEnabled ? <LeftSidebar /> : null}

        <main className="flex min-h-0 flex-col bg-bg">
          {centerView.type === 'dashboard' ? <DashboardView /> : null}
          {centerView.type === 'chapter' ? <ChapterEditor /> : null}
          {centerView.type === 'arc-planner' ? <ArcPlannerView bookId={centerView.bookId} /> : null}
          {centerView.type === 'settings' ? <SettingsView /> : null}
        </main>

        {!settings.focusModeEnabled && settings.showRightPanel ? <BiblePanel /> : null}
      </div>

      {!settings.focusModeEnabled ? (
        <ResizableHandle
          initialWidth={sidebarWidth}
          side="left"
          className="left-0"
          style={{ transform: `translateX(${sidebarWidth - 3}px)` }}
          onChange={(width) => setSidebarWidth(clamp(width, 250, 480))}
          onCommit={(width) => void updateSettings({ leftSidebarWidthPx: clamp(width, 250, 480) })}
        />
      ) : null}

      {!settings.focusModeEnabled && settings.showRightPanel ? (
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
