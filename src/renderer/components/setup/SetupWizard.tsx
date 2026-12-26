import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, FolderOpen, HardDriveDownload, RefreshCcw } from 'lucide-react'
import { APP_DESCRIPTION, APP_NAME } from '@shared/app-metadata'
import { Button, Card, Input } from '../common/ui'
import { AppLogo } from '../common/AppLogo'
import { useAppStore } from '@renderer/stores/use-app-store'

export function SetupWizard(): JSX.Element {
  const bootstrapPayload = useAppStore((state) => state.bootstrapPayload)
  const error = useAppStore((state) => state.error)
  const completeSetup = useAppStore((state) => state.completeSetup)
  const bootstrapApp = useAppStore((state) => state.bootstrapApp)
  const dismissError = useAppStore((state) => state.dismissError)
  const [step, setStep] = useState(0)
  const [storagePath, setStoragePath] = useState('')
  const [manualStoragePath, setManualStoragePath] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const detection = bootstrapPayload?.driveDetection
  const defaultPath = useMemo(
    () =>
      bootstrapPayload?.settings?.storagePath ??
      bootstrapPayload?.bootstrap.storagePathOverride ??
      detection?.suggestedStoragePath ??
      '',
    [bootstrapPayload, detection]
  )

  useEffect(() => {
    setStoragePath(defaultPath)
  }, [defaultPath])

  const trimmedPath = storagePath.trim()
  const resolvedFinalPath = useMemo(() => formatResolvedWorkspacePath(trimmedPath), [trimmedPath])

  const goToStep = (nextStep: number): void => {
    dismissError()
    setStep(nextStep)
  }

  const handlePathChange = (nextPath: string): void => {
    if (error) {
      dismissError()
    }
    setStoragePath(nextPath)
  }

  const chooseFolder = async (): Promise<void> => {
    const selected = await window.api.workspace.pickFolder(trimmedPath || defaultPath)
    if (selected) {
      dismissError()
      setStoragePath(selected)
      setManualStoragePath(true)
      setStep(2)
    }
  }

  const finishSetup = async (): Promise<void> => {
    if (!trimmedPath) {
      return
    }

    setSubmitting(true)
    try {
      await completeSetup({
        storagePath: trimmedPath,
        manualStoragePath
      })
    } catch {
      // Keep the user on Step 2 with the error visible so they can immediately adjust the folder path.
      setStep(1)
    } finally {
      setSubmitting(false)
    }
  }

  const rerunDetection = async (): Promise<void> => {
    dismissError()
    await bootstrapApp()
    setStep(1)
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-bg px-6 py-10">
      <Card className="w-full max-w-3xl p-8">
        <div className="mb-8 flex items-center justify-between text-sm text-textMuted">
          <div className="flex items-center gap-3">
            <AppLogo className="h-9 w-9" />
            <div className="font-medium text-text">{APP_NAME} Setup</div>
          </div>
          <div>{step + 1} / 3</div>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            {error}
          </div>
        ) : null}

        {step === 0 ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-3xl font-semibold text-text">Welcome to {APP_NAME}</h1>
              <p className="mt-3 max-w-2xl text-base text-textMuted">{APP_DESCRIPTION}</p>
            </div>

            <div className="grid gap-4 rounded-2xl border border-border bg-panelAlt p-5 md:grid-cols-3">
              <InfoCard
                title="Series-first"
                text="Organize by series, book, and chapter with clear progress tracking."
              />
              <InfoCard
                title="Story Bible nearby"
                text="Keep characters, places, and worldbuilding open beside your draft."
              />
              <InfoCard
                title="Your files, always local"
                text="Save safely to a local folder or sync automatically through Google Drive."
              />
            </div>

            <div className="flex justify-end">
              <Button onClick={() => goToStep(1)}>Continue</Button>
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold text-text">Sync Setup</h1>
              <p className="mt-2 text-sm text-textMuted">
                Choose the folder where {APP_NAME} will store your manuscripts, Story Bible, and
                local version backups.
              </p>
            </div>

            {detection?.found && detection.writingFolderExists ? (
              <StatusPanel
                icon={<CheckCircle2 className="h-6 w-6 text-success" />}
                title="We found your Google Drive Writing folder"
                text={`Your manuscripts will be saved at ${detection.suggestedStoragePath} and synced across your devices.`}
                tone="success"
              />
            ) : null}

            {detection?.found && !detection.writingFolderExists ? (
              <StatusPanel
                icon={<AlertCircle className="h-6 w-6 text-warning" />}
                title="Google Drive is installed, but the Writing folder is missing"
                text="We can create My Drive/Writing/WritingTool for you now, or you can choose a different folder."
                tone="warning"
              />
            ) : null}

            {!detection?.found ? (
              <StatusPanel
                icon={<AlertCircle className="h-6 w-6 text-warning" />}
                title="Google Drive was not found"
                text="You can install Google Drive and check again, or pick any local folder now and connect sync later."
                tone="warning"
              />
            ) : null}

            <div className="rounded-2xl border border-border bg-panelAlt p-5">
              <label
                htmlFor="setup-storage-path"
                className="mb-2 block text-sm font-medium text-text"
              >
                Workspace folder
              </label>
              <Input
                id="setup-storage-path"
                value={storagePath}
                onChange={(event) => handlePathChange(event.target.value)}
                placeholder="Choose a folder or enter a directory path..."
              />
              <p className="mt-2 text-xs text-textMuted">
                {trimmedPath
                  ? resolvedFinalPath === trimmedPath
                    ? `Workspace files will be stored in ${resolvedFinalPath}.`
                    : `New workspaces are created in ${resolvedFinalPath} (existing workspaces at the selected folder are reused directly).`
                  : 'Choose or enter a folder to enable Continue.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              {detection?.found ? (
                <Button
                  onClick={() => {
                    handlePathChange(detection.suggestedStoragePath ?? storagePath)
                    setManualStoragePath(false)
                    goToStep(2)
                  }}
                >
                  {detection.writingFolderExists ? 'Use Detected Folder' : 'Create Writing Folder'}
                </Button>
              ) : null}

              {!detection?.found ? (
                <>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void window.api.workspace.openExternal(
                        'https://www.google.com/drive/download/'
                      )
                    }
                  >
                    <HardDriveDownload className="mr-2 h-4 w-4" />
                    Install Google Drive
                  </Button>
                  <Button variant="secondary" onClick={rerunDetection}>
                    <RefreshCcw className="mr-2 h-4 w-4" />
                    Check Again
                  </Button>
                </>
              ) : null}

              <Button variant="secondary" onClick={() => void chooseFolder()}>
                <FolderOpen className="mr-2 h-4 w-4" />
                {trimmedPath ? 'Choose Different Folder' : 'Choose Folder'}
              </Button>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => goToStep(0)}>
                Back
              </Button>
              <Button
                onClick={() => {
                  if (trimmedPath) {
                    goToStep(2)
                  }
                }}
                disabled={!trimmedPath}
              >
                Continue
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold text-text">You&apos;re all set</h1>
              <p className="mt-2 text-sm text-textMuted">
                {detection?.found
                  ? 'Your work will automatically sync between your devices through Google Drive.'
                  : 'Your manuscripts will be saved locally. You can enable Google Drive sync later in Settings.'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-panelAlt p-5">
              <div className="text-sm font-medium text-text">Workspace folder</div>
              <div className="mt-2 break-all text-sm text-textMuted">{resolvedFinalPath}</div>
              {resolvedFinalPath !== trimmedPath ? (
                <p className="mt-2 text-xs text-textMuted">
                  If an existing {APP_NAME} workspace already lives directly inside {trimmedPath},
                  it will be opened in place.
                </p>
              ) : null}
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => goToStep(1)}>
                Back
              </Button>
              <Button onClick={() => void finishSetup()} disabled={!trimmedPath || submitting}>
                {submitting ? 'Creating Workspace...' : `Launch ${APP_NAME}`}
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  )
}

function formatResolvedWorkspacePath(rawPath: string): string {
  if (!rawPath) {
    return ''
  }
  const sep = rawPath.includes('\\') && !rawPath.includes('/') ? '\\' : '/'
  const stripped = rawPath.replace(/[\\/]+$/, '')
  if (!stripped) {
    return rawPath
  }
  const lastSegment = stripped.split(/[\\/]/).pop()
  if (lastSegment === 'WritingTool') {
    return stripped
  }
  return `${stripped}${sep}WritingTool`
}

function StatusPanel({
  icon,
  title,
  text,
  tone
}: {
  icon: JSX.Element
  title: string
  text: string
  tone: 'success' | 'warning'
}): JSX.Element {
  return (
    <div
      className={`rounded-2xl border p-5 ${
        tone === 'success'
          ? 'border-success/30 bg-success/10'
          : 'border-warning/30 bg-warning/10'
      }`}
    >
      <div className="flex items-start gap-4">
        {icon}
        <div>
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <p className="mt-1 text-sm text-textMuted">{text}</p>
        </div>
      </div>
    </div>
  )
}

function InfoCard({ title, text }: { title: string; text: string }): JSX.Element {
  return (
    <div className="rounded-2xl border border-border bg-panel p-4">
      <h2 className="font-medium text-text">{title}</h2>
      <p className="mt-2 text-sm text-textMuted">{text}</p>
    </div>
  )
}
