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

  const chooseFolder = async (): Promise<void> => {
    const selected = await window.api.workspace.pickFolder(storagePath || defaultPath)
    if (selected) {
      setStoragePath(selected)
      setManualStoragePath(true)
      setStep(2)
    }
  }

  const finishSetup = async (): Promise<void> => {
    if (!storagePath) {
      return
    }

    setSubmitting(true)
    try {
      await completeSetup({
        storagePath,
        manualStoragePath
      })
    } finally {
      setSubmitting(false)
    }
  }

  const rerunDetection = async (): Promise<void> => {
    await bootstrapApp()
    setStep(1)
  }

  return (
    <div className="flex h-full items-center justify-center bg-bg px-6 py-10">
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
              <p className="mt-3 max-w-2xl text-base text-textMuted">
                {APP_DESCRIPTION}
              </p>
            </div>

            <div className="grid gap-4 rounded-2xl border border-border bg-panelAlt p-5 md:grid-cols-3">
              <InfoCard title="Series-first" text="Organize by series, book, and chapter with synced status tracking." />
              <InfoCard title="Bibles nearby" text="Keep your series and book reference material visible while drafting." />
              <InfoCard title="Google Drive sync" text="Use your existing offline Drive mount so the app works on both machines." />
            </div>

            <div className="flex justify-end">
              <Button onClick={() => setStep(1)}>Continue</Button>
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold text-text">Sync Setup</h1>
              <p className="mt-2 text-sm text-textMuted">
                We checked your machine for Google Drive and the Writing folder.
              </p>
            </div>

            {detection?.found && detection.writingFolderExists ? (
              <StatusPanel
                icon={<CheckCircle2 className="h-6 w-6 text-success" />}
                title="We found your Google Drive Writing folder"
                text={`Your data will be stored at ${detection.suggestedStoragePath} and synced across your devices.`}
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
                text="You can install Google Drive and check again, or continue with a local folder and enable sync later."
                tone="warning"
              />
            ) : null}

            <div className="rounded-2xl border border-border bg-panelAlt p-5">
              <label htmlFor="setup-storage-path" className="mb-2 block text-sm font-medium text-text">
                Storage path
              </label>
              <Input
                id="setup-storage-path"
                value={storagePath}
                onChange={(event) => setStoragePath(event.target.value)}
              />
              <p className="mt-2 text-xs text-textMuted">
                Advanced users can override the detected path here. The selected folder will contain
                settings.json, sessions/, and series/.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              {detection?.found ? (
                <Button
                  onClick={() => {
                    setStoragePath(detection.suggestedStoragePath ?? storagePath)
                    setManualStoragePath(false)
                    setStep(2)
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
                      void window.api.workspace.openExternal('https://www.google.com/drive/download/')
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
                Choose Different Folder
              </Button>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(0)}>
                Back
              </Button>
              <Button
                onClick={() => {
                  if (storagePath) {
                    setStep(2)
                  }
                }}
                disabled={!storagePath}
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
                  : 'You can set up Google Drive sync later from Settings.'}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-panelAlt p-5">
              <div className="text-sm font-medium text-text">Final storage path</div>
              <div className="mt-2 break-all text-sm text-textMuted">{storagePath}</div>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => void finishSetup()} disabled={!storagePath || submitting}>
                {submitting ? 'Creating Workspace...' : `Launch ${APP_NAME}`}
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  )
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
