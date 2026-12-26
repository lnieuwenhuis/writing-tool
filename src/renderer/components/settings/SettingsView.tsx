import { useEffect, useState } from 'react'
import { Button, Card, Input, SectionTitle, Select } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'

export function SettingsView(): JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const loadWorkspace = useAppStore((state) => state.loadWorkspace)
  const rerunSetup = useAppStore((state) => state.rerunSetup)
  const [draft, setDraft] = useState(settings)
  const [clientSecretInput, setClientSecretInput] = useState('')
  const [hasLocalEdits, setHasLocalEdits] = useState(false)
  const [googleBusy, setGoogleBusy] = useState<'connect' | 'sync' | 'disconnect' | null>(null)
  const [googleFeedback, setGoogleFeedback] = useState<string>()
  const [googleError, setGoogleError] = useState<string>()

  useEffect(() => {
    if (hasLocalEdits) {
      return
    }

    setDraft(settings)
  }, [hasLocalEdits, settings])

  if (!settings || !draft) {
    return <div className="h-full bg-bg" />
  }

  const googleAuth = draft.googleAuth ?? { connected: false }
  const updateDraft = (nextDraft: typeof draft): void => {
    setDraft(nextDraft)
    setHasLocalEdits(true)
  }

  const handleGoogleConnect = async (): Promise<void> => {
    if (typeof window.api.google.connect !== 'function') {
      setGoogleError('Google integration is not loaded in this app session. Quit WritingTool completely and reopen it.')
      setGoogleFeedback(undefined)
      return
    }

    if (!googleAuth.clientId?.trim()) {
      setGoogleError('Enter a Google OAuth client ID first.')
      setGoogleFeedback(undefined)
      return
    }

    setGoogleBusy('connect')
    setGoogleError(undefined)
    setGoogleFeedback(undefined)

    try {
      const connectedSettings = await window.api.google.connect({
        clientId: googleAuth.clientId.trim(),
        clientSecret: clientSecretInput.trim() || undefined
      })
      setDraft(connectedSettings)
      setClientSecretInput('')
      setHasLocalEdits(false)

      const summary = await window.api.google.syncImports()
      await loadWorkspace()

      setGoogleFeedback(
        `Connected${connectedSettings.googleAuth?.email ? ` as ${connectedSettings.googleAuth.email}` : ''}. Imported ${summary.chaptersImported} chapter(s), upserted ${summary.bibleEntriesUpserted} bible entries, removed ${summary.bibleEntriesRemoved} stale parsed entries.`
      )
      if (summary.warnings && summary.warnings.length > 0) {
        setGoogleError(summary.warnings.join(' | '))
      }
    } catch (error) {
      setGoogleError(error instanceof Error ? error.message : 'Google connection failed')
    } finally {
      setGoogleBusy(null)
    }
  }

  const handleGoogleSync = async (): Promise<void> => {
    if (typeof window.api.google.syncImports !== 'function') {
      setGoogleError('Google integration is not loaded in this app session. Quit WritingTool completely and reopen it.')
      setGoogleFeedback(undefined)
      return
    }

    setGoogleBusy('sync')
    setGoogleError(undefined)
    setGoogleFeedback(undefined)

    try {
      const summary = await window.api.google.syncImports()
      await loadWorkspace()

      setGoogleFeedback(
        `Imported ${summary.chaptersImported} chapter(s), upserted ${summary.bibleEntriesUpserted} bible entries, removed ${summary.bibleEntriesRemoved} stale parsed entries.`
      )
      if (summary.warnings && summary.warnings.length > 0) {
        setGoogleError(summary.warnings.join(' | '))
      }
    } catch (error) {
      setGoogleError(error instanceof Error ? error.message : 'Google sync failed')
    } finally {
      setGoogleBusy(null)
    }
  }

  const handleGoogleDisconnect = async (): Promise<void> => {
    if (typeof window.api.google.disconnect !== 'function') {
      setGoogleError('Google integration is not loaded in this app session. Quit WritingTool completely and reopen it.')
      setGoogleFeedback(undefined)
      return
    }

    setGoogleBusy('disconnect')
    setGoogleError(undefined)
    setGoogleFeedback(undefined)

    try {
      const disconnectedSettings = await window.api.google.disconnect()
      setDraft(disconnectedSettings)
      setHasLocalEdits(false)
      await loadWorkspace()
      setGoogleFeedback('Disconnected Google account. Imported content already stored locally remains available.')
    } catch (error) {
      setGoogleError(error instanceof Error ? error.message : 'Google disconnect failed')
    } finally {
      setGoogleBusy(null)
    }
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <SectionTitle title="Settings" subtitle="Appearance, storage, goals, and Google integration." />

        <div className="grid gap-6 xl:grid-cols-2">
          <Card className="p-5">
            <SectionTitle title="Appearance" subtitle="Theme, font, and focus mode defaults." />
            <div className="mt-4 space-y-4">
              <Field label="Theme">
                <Select
                  value={draft.theme}
                  onChange={(event) =>
                    updateDraft({ ...draft, theme: event.target.value as typeof draft.theme })
                  }
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </Select>
              </Field>
              <Field label="Font Size">
                <Input
                  type="number"
                  min={14}
                  max={28}
                  value={draft.fontSize}
                  onChange={(event) =>
                    updateDraft({ ...draft, fontSize: Number(event.target.value) || 18 })
                  }
                />
              </Field>
              <Field label="Font Family">
                <Input
                  value={draft.fontFamily}
                  onChange={(event) => updateDraft({ ...draft, fontFamily: event.target.value })}
                />
              </Field>
              <Field label="Focus Mode Default">
                <Select
                  value={draft.focusModeEnabled ? 'on' : 'off'}
                  onChange={(event) =>
                    updateDraft({ ...draft, focusModeEnabled: event.target.value === 'on' })
                  }
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </Select>
              </Field>
            </div>
          </Card>

          <Card className="p-5">
            <SectionTitle title="Writing Goals" subtitle="Autosave interval and daily targets." />
            <div className="mt-4 space-y-4">
              <Field label="Autosave Interval">
                <Select
                  value={String(draft.autoSaveIntervalMs)}
                  onChange={(event) =>
                    updateDraft({ ...draft, autoSaveIntervalMs: Number(event.target.value) || 3000 })
                  }
                >
                  <option value="2000">Every 2 seconds</option>
                  <option value="3000">Every 3 seconds</option>
                  <option value="5000">Every 5 seconds</option>
                </Select>
              </Field>
              <Field label="Daily Word Goal">
                <Input
                  type="number"
                  min={100}
                  step={100}
                  value={draft.dailyWordCountGoal}
                  onChange={(event) =>
                    updateDraft({ ...draft, dailyWordCountGoal: Number(event.target.value) || 1000 })
                  }
                />
              </Field>
              <Field label="Show Bible Panel by Default">
                <Select
                  value={draft.showRightPanel ? 'yes' : 'no'}
                  onChange={(event) =>
                    updateDraft({ ...draft, showRightPanel: event.target.value === 'yes' })
                  }
                >
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </Field>
            </div>
          </Card>

          <Card className="p-5">
            <SectionTitle title="Storage" subtitle="Your synced workspace location." />
            <div className="mt-4 space-y-4">
              <Field label="Current Storage Path">
                <Input value={draft.storagePath} readOnly />
              </Field>
              <p className="text-sm text-textMuted">
                To move the workspace cleanly, rerun setup and point the app at a different folder. Existing data is not automatically copied.
              </p>
              <div className="flex gap-3">
                <Button variant="secondary" onClick={() => void rerunSetup()}>
                  Rerun Setup
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <SectionTitle
              title="Google Docs"
              subtitle="Connect once to import actual chapter text and parse existing Google Doc bibles."
            />
            <div className="mt-4 space-y-4">
              <Field label="Client ID">
                <Input
                  value={googleAuth.clientId ?? ''}
                  onChange={(event) =>
                    updateDraft({
                      ...draft,
                      googleAuth: {
                        ...googleAuth,
                        connected: googleAuth.connected ?? false,
                        clientId: event.target.value
                      }
                    })
                  }
                />
              </Field>
              <Field label="Client Secret (Optional)">
                <Input
                  type="password"
                  placeholder={
                    googleAuth.hasClientSecret
                      ? 'Stored securely on this device (leave blank to keep)'
                      : 'Optional for Desktop OAuth clients'
                  }
                  value={clientSecretInput}
                  onChange={(event) => setClientSecretInput(event.target.value)}
                />
              </Field>
              <div className="rounded-2xl border border-border bg-panelAlt p-4 text-sm text-textMuted">
                Connected:{' '}
                {googleAuth.connected
                  ? `Yes${googleAuth.email ? ` (${googleAuth.email})` : ''}`
                  : googleAuth.clientId
                    ? 'No (reconnect on this device to sync Google Docs)'
                    : 'No'}
              </div>
              <details className="rounded-2xl border border-border bg-panelAlt px-4 py-3 text-sm text-textMuted">
                <summary className="cursor-pointer font-medium text-text">
                  Setup notes for Google Drive &amp; Docs API
                </summary>
                <p className="mt-2 leading-relaxed">
                  Google Drive shortcut files (<code>.gdoc</code>) only store document pointers.
                  Importing chapter prose and Story Bible entries requires a one-time Google sign-in.
                  Desktop OAuth clients may not require a client secret — leave it blank if Google
                  does not show one. Enable both the Google Drive API and Google Docs API in the
                  same Google Cloud project so chapter text and table colors sync cleanly.
                </p>
              </details>
              {googleFeedback ? (
                <div className="rounded-2xl border border-success/30 bg-success/10 p-4 text-sm text-success">
                  {googleFeedback}
                </div>
              ) : null}
              {googleError ? (
                <div className="rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">
                  {googleError}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void handleGoogleConnect()} disabled={googleBusy !== null}>
                  {googleBusy === 'connect' ? 'Connecting...' : 'Connect And Import'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleGoogleSync()}
                  disabled={googleBusy !== null || !googleAuth.connected}
                >
                  {googleBusy === 'sync' ? 'Syncing...' : 'Sync Imported Docs'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void handleGoogleDisconnect()}
                  disabled={googleBusy !== null || !googleAuth.connected}
                >
                  {googleBusy === 'disconnect' ? 'Disconnecting...' : 'Disconnect'}
                </Button>
              </div>
            </div>
          </Card>
        </div>

        <div className="flex justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(settings)
              setClientSecretInput('')
              setHasLocalEdits(false)
            }}
          >
            Reset
          </Button>
          <Button
            onClick={() =>
              void (async () => {
                const savedSettings = await updateSettings(draft)
                void savedSettings
                setHasLocalEdits(false)
              })()
            }
          >
            Save Settings
          </Button>
        </div>
      </div>
    </div>
  )
}

function Field({
  label,
  children
}: {
  label: string
  children: JSX.Element
}): JSX.Element {
  return (
    <label className="block">
      <div className="mb-2 text-sm font-medium text-text">{label}</div>
      {children}
    </label>
  )
}
