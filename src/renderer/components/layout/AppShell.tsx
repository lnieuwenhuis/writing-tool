import { useEffect, useMemo, useState } from 'react'
import { clamp } from '@shared/utils'
import { BiblePanel } from '../bible/BiblePanel'
import { DashboardView } from '../dashboard/DashboardView'
import { ChapterEditor } from '../editor/ChapterEditor'
import { ArcPlannerView } from '../arc-planner/ArcPlannerView'
import { SettingsView } from '../settings/SettingsView'
import { LeftSidebar } from '../sidebar/LeftSidebar'
import { ResizableHandle } from './ResizableHandle'
import { useAppStore } from '@renderer/stores/use-app-store'

export function AppShell(): JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const centerView = useAppStore((state) => state.centerView)
  const currentChapter = useAppStore((state) => state.currentChapter)
  const updateSettings = useAppStore((state) => state.updateSettings)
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
      return `${sidebarWidth}px minmax(0, 1fr) ${rightPanelWidth}px`
    }

    return `${sidebarWidth}px minmax(0, 1fr)`
  }, [rightPanelWidth, settings?.focusModeEnabled, settings?.showRightPanel, sidebarWidth])

  if (!settings) {
    return <div className="h-full bg-bg" />
  }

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

      {settings.focusModeEnabled && currentChapter ? (
        <div className="pointer-events-none absolute bottom-6 right-6 rounded-full border border-border bg-panel px-4 py-2 text-sm text-textMuted shadow-panel">
          {currentChapter.wordCount} words
        </div>
      ) : null}
    </div>
  )
}
