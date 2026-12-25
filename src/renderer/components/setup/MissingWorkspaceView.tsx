import { useState } from 'react'
import { AlertTriangle, FolderOpen, RefreshCcw, RotateCcw } from 'lucide-react'
import { APP_NAME } from '@shared/app-metadata'
import { useAppStore } from '@renderer/stores/use-app-store'
import { AppLogo } from '../common/AppLogo'
import { Button, Card, Input } from '../common/ui'

export function MissingWorkspaceView(): JSX.Element {
  const missingStoragePath = useAppStore((state) => state.missingStoragePath)
  const error = useAppStore((state) => state.error)
  const bootstrapApp = useAppStore((state) => state.bootstrapApp)
  const relocateWorkspace = useAppStore((state) => state.relocateWorkspace)
  const rerunSetup = useAppStore((state) => state.rerunSetup)

  const [candidatePath, setCandidatePath] = useState(missingStoragePath ?? '')
  const [submitting, setSubmitting] = useState(false)

  const handlePickFolder = async (): Promise<void> => {
    const picked = await window.api.workspace.pickFolder(candidatePath || missingStoragePath)
    if (picked) {
      setCandidatePath(picked)
    }
  }

  const handleRelocate = async (): Promise<void> => {
    if (!candidatePath.trim()) {
      return
    }

    setSubmitting(true)
    try {
      await relocateWorkspace(candidatePath.trim())
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-bg px-6 py-10">
      <Card className="w-full max-w-2xl space-y-6 p-8">
        <div className="flex items-center gap-3">
          <AppLogo className="h-9 w-9" />
          <div className="font-medium text-text">{APP_NAME} — Workspace Recovery</div>
        </div>

        <div className="rounded-2xl border border-warning/40 bg-warning/10 p-5">
          <div className="flex items-start gap-4">
            <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-warning" />
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-text">Workspace folder not found</h1>
              <p className="text-sm text-textMuted">
                {APP_NAME} could not find your workspace at the previously configured location. Your
                drive may be unmounted or the folder may have been moved or renamed.
              </p>
              {missingStoragePath ? (
                <div className="mt-2 break-all rounded-xl border border-border bg-panel px-3 py-2 font-mono text-xs text-text">
                  {missingStoragePath}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {error ? (
          <div className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            {error}
          </div>
        ) : null}

        <div className="space-y-2">
          <label htmlFor="relocate-path-input" className="block text-sm font-medium text-text">
            Locate moved workspace folder
          </label>
          <div className="flex gap-2">
            <Input
              id="relocate-path-input"
              value={candidatePath}
              onChange={(event) => setCandidatePath(event.target.value)}
              placeholder="/path/to/WritingTool"
            />
            <Button variant="secondary" type="button" onClick={() => void handlePickFolder()}>
              <FolderOpen className="mr-2 h-4 w-4" />
              Browse
            </Button>
          </div>
          <p className="text-xs text-textMuted">
            Point to the moved WritingTool folder (or its parent folder) to reconnect without losing
            any chapters or version history.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex gap-2">
            <Button variant="secondary" type="button" onClick={() => void bootstrapApp()}>
              <RefreshCcw className="mr-2 h-4 w-4" />
              Retry Original Path
            </Button>
            <Button variant="ghost" type="button" onClick={() => void rerunSetup()}>
              <RotateCcw className="mr-2 h-4 w-4" />
              Run Full Setup
            </Button>
          </div>
          <Button
            type="button"
            disabled={!candidatePath.trim() || submitting}
            onClick={() => void handleRelocate()}
          >
            {submitting ? 'Reconnecting...' : 'Locate Moved Folder'}
          </Button>
        </div>
      </Card>
    </div>
  )
}
