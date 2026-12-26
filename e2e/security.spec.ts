import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

const appEntry = resolve(__dirname, '../out/main/index.js')

let tempUserDataDir: string

test.beforeEach(() => {
  tempUserDataDir = mkdtempSync(join(tmpdir(), 'writing-tool-e2e-sec-userdata-'))
})

test.afterEach(() => {
  rmSync(tempUserDataDir, { recursive: true, force: true })
})

// Note: Linux Docker/CI launches Electron with `--no-sandbox` for unprivileged container compatibility;
// this test verifies configured BrowserWindow `sandbox: true` & `contextIsolation: true` preferences,
// preload bridge isolation, CSP enforcement, and main-process IPC input/URL validation.
test('configures Electron sandbox, contextIsolation, CSP, and enforces IPC URL/input validation', async () => {
  const electronApp = await electron.launch({
    args: [
      appEntry,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      `--user-data-dir=${tempUserDataDir}`
    ],
    env: {
      ...process.env,
      NODE_ENV: 'production'
    }
  })

  try {
    const window = await electronApp.firstWindow()
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })
    window.on('pageerror', (err) => {
      pageErrors.push(err.message)
    })

    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByText('Welcome to WritingTool')).toBeVisible({
      timeout: 15000
    })

    // Verify sandbox + contextIsolation + no legacy window.electron bridge
    const globals = await window.evaluate(() => {
      const w = window as unknown as Record<string, unknown>
      return {
        hasRequire: typeof w.require !== 'undefined',
        hasProcess: typeof w.process !== 'undefined',
        hasBuffer: typeof w.Buffer !== 'undefined',
        hasLegacyElectron: typeof w.electron !== 'undefined',
        hasApi: typeof w.api === 'object' && w.api !== null,
        cspMeta: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null
      }
    })

    expect(globals.hasRequire).toBe(false)
    expect(globals.hasProcess).toBe(false)
    expect(globals.hasBuffer).toBe(false)
    expect(globals.hasLegacyElectron).toBe(false)
    expect(globals.hasApi).toBe(true)
    expect(globals.cspMeta).toContain("script-src 'self'")
    expect(globals.cspMeta).toContain("object-src 'none'")

    // Verify main-process BrowserWindow webPreferences confirm sandbox & contextIsolation
    const webPrefs = await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const prefs = (win.webContents as any).getLastWebPreferences?.() ?? {}
      return {
        contextIsolation: prefs.contextIsolation,
        nodeIntegration: prefs.nodeIntegration,
        sandbox: prefs.sandbox,
        webSecurity: prefs.webSecurity
      }
    })
    expect(webPrefs.contextIsolation).toBe(true)
    expect(webPrefs.nodeIntegration).toBe(false)
    expect(webPrefs.sandbox).toBe(true)
    expect(webPrefs.webSecurity).toBe(true)

    // Verify IPC rejects dangerous external URL protocols and invalid setup paths
    const blockedUrlError = await window.evaluate(async () => {
      try {
        await window.api.workspace.openExternal('file:///etc/passwd')
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    })
    expect(blockedUrlError).toMatch(/Blocked disallowed external URL/)

    const invalidSetupError = await window.evaluate(async () => {
      try {
        await window.api.workspace.initialize({ storagePath: 'relative/not-allowed' })
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    })
    expect(invalidSetupError).toMatch(/absolute path/)

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
  } finally {
    await electronApp.close()
  }
})
