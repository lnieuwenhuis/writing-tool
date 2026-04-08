import { useEffect, useState } from 'react'
import { Button, Card, Input, SectionTitle, Select } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'

export function SettingsView(): JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const rerunSetup = useAppStore((state) => state.rerunSetup)
  const [draft, setDraft] = useState(settings)

  useEffect(() => {
    setDraft(settings)
  }, [settings])

  if (!settings || !draft) {
    return <div className="h-full bg-bg" />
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
                  onChange={(event) => setDraft({ ...draft, theme: event.target.value as typeof draft.theme })}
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
                  onChange={(event) => setDraft({ ...draft, fontSize: Number(event.target.value) || 18 })}
                />
              </Field>
              <Field label="Font Family">
                <Input
                  value={draft.fontFamily}
                  onChange={(event) => setDraft({ ...draft, fontFamily: event.target.value })}
                />
              </Field>
              <Field label="Focus Mode Default">
                <Select
                  value={draft.focusModeEnabled ? 'on' : 'off'}
                  onChange={(event) =>
                    setDraft({ ...draft, focusModeEnabled: event.target.value === 'on' })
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
              <Field label="Autosave Interval (ms)">
                <Select
                  value={String(draft.autoSaveIntervalMs)}
                  onChange={(event) =>
                    setDraft({ ...draft, autoSaveIntervalMs: Number(event.target.value) || 3000 })
                  }
                >
                  <option value="2000">2000</option>
                  <option value="3000">3000</option>
                  <option value="5000">5000</option>
                </Select>
              </Field>
              <Field label="Daily Word Goal">
                <Input
                  type="number"
                  min={100}
                  step={100}
                  value={draft.dailyWordCountGoal}
                  onChange={(event) =>
                    setDraft({ ...draft, dailyWordCountGoal: Number(event.target.value) || 1000 })
                  }
                />
              </Field>
              <Field label="Show Bible Panel by Default">
                <Select
                  value={draft.showRightPanel ? 'yes' : 'no'}
                  onChange={(event) =>
                    setDraft({ ...draft, showRightPanel: event.target.value === 'yes' })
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
            <SectionTitle title="Google Docs" subtitle="Store OAuth client details for future import/export." />
            <div className="mt-4 space-y-4">
              <Field label="Client ID">
                <Input
                  value={draft.googleAuth?.clientId ?? ''}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      googleAuth: {
                        ...draft.googleAuth,
                        connected: draft.googleAuth?.connected ?? false,
                        clientId: event.target.value
                      }
                    })
                  }
                />
              </Field>
              <Field label="Client Secret">
                <Input
                  value={draft.googleAuth?.clientSecret ?? ''}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      googleAuth: {
                        ...draft.googleAuth,
                        connected: draft.googleAuth?.connected ?? false,
                        clientSecret: event.target.value
                      }
                    })
                  }
                />
              </Field>
              <div className="rounded-2xl border border-border bg-panelAlt p-4 text-sm text-textMuted">
                Connected: {draft.googleAuth?.connected ? `Yes${draft.googleAuth.email ? ` (${draft.googleAuth.email})` : ''}` : 'No'}
              </div>
            </div>
          </Card>
        </div>

        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setDraft(settings)}>
            Reset
          </Button>
          <Button onClick={() => void updateSettings(draft)}>Save Settings</Button>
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
