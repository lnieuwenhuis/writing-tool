import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const appEntry = resolve(__dirname, '../out/main/index.js')

test.describe('WritingTool Electron smoke & baseline verification', () => {
  let userDataDir: string
  let workspaceDir: string

  test.beforeEach(() => {
    userDataDir = mkdtempSync(join(tmpdir(), 'wt-userdata-'))
    workspaceDir = mkdtempSync(join(tmpdir(), 'wt-workspace-'))
  })

  test.afterEach(() => {
    rmSync(userDataDir, { recursive: true, force: true })
    rmSync(workspaceDir, { recursive: true, force: true })
  })

  test('completes setup wizard, creates series/book/chapter, writes prose, persists across relaunch, and navigates views', async () => {
    expect(existsSync(appEntry), 'Run `npm run build` before `npm run test:e2e`').toBe(true)

    const launchApp = async (): Promise<Awaited<ReturnType<typeof electron.launch>>> =>
      electron.launch({
        args: [
          appEntry,
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          `--user-data-dir=${userDataDir}`
        ],
        env: {
          ...process.env,
          NODE_ENV: 'production'
        }
      })

    const consoleErrors: string[] = []
    const pageErrors: string[] = []

    const electronApp = await launchApp()
    try {
      const window = await electronApp.firstWindow()
      window.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text())
        }
      })
      window.on('pageerror', (err) => {
        pageErrors.push(String(err))
      })

      await window.waitForLoadState('domcontentloaded')

      // Step 1: Welcome
      await expect(window.getByText('Welcome to WritingTool')).toBeVisible()
      await window.getByRole('button', { name: 'Continue' }).click()

      // Step 2: Sync Setup -> set local temp workspace path
      await expect(window.getByText('Sync Setup')).toBeVisible()
      const storageInput = window.locator('input').first()
      await storageInput.fill(workspaceDir)
      await window.getByRole('button', { name: 'Continue' }).click()

      // Step 3: Launch
      await expect(window.getByText("You're all set")).toBeVisible()
      await window.getByRole('button', { name: 'Launch WritingTool' }).click()

      // Main shell should appear on Dashboard
      await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()
      expect(existsSync(join(workspaceDir, 'WritingTool', 'settings.json'))).toBe(true)

      // Create Series, Book, Chapter via LeftSidebar inline forms
      const seriesInput = window.getByPlaceholder('New series name')
      await seriesInput.fill('Test Saga')
      await seriesInput.press('Enter')
      await expect(window.locator('select').first()).toContainText('Test Saga')

      const bookInput = window.getByPlaceholder('New book title')
      await bookInput.fill('Book One')
      await bookInput.press('Enter')
      await expect(window.locator('select').nth(1)).toContainText('Book One')

      const chapterInput = window.getByPlaceholder('New chapter title')
      await chapterInput.fill('Chapter 1: Harbor Storm')
      await chapterInput.press('Enter')

      // Chapter editor should open and allow typing prose
      const editor = window.locator('.ProseMirror')
      await expect(editor).toBeVisible()
      await editor.click()
      await window.keyboard.type('The storm broke over the harbor at dawn.')

      // Save via Cmd/Ctrl+S
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()

      // Navigate across core views
      await window.getByRole('button', { name: 'Arc Planner' }).click()
      await expect(window.getByRole('heading', { name: 'Arc Planner' })).toBeVisible()

      await window.getByRole('button', { name: 'Settings' }).click()
      await expect(window.getByRole('heading', { name: 'Storage' })).toBeVisible()
      await expect(window.getByRole('heading', { name: 'Google Docs' })).toBeVisible()

      await window.getByRole('button', { name: 'Dashboard' }).click()
      await expect(window.getByText('Chapter 1: Harbor Storm').first()).toBeVisible()

      expect(pageErrors).toEqual([])
      expect(consoleErrors).toEqual([])
    } finally {
      await electronApp.close()
    }

    // Relaunch to verify persistence
    const relaunchConsoleErrors: string[] = []
    const relaunchPageErrors: string[] = []
    const relaunched = await launchApp()
    try {
      const window = await relaunched.firstWindow()
      window.on('console', (msg) => {
        if (msg.type() === 'error') {
          relaunchConsoleErrors.push(msg.text())
        }
      })
      window.on('pageerror', (err) => {
        relaunchPageErrors.push(String(err))
      })
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()
      await window.getByText('Chapter 1: Harbor Storm').first().click()
      await expect(window.locator('.ProseMirror')).toContainText(
        'The storm broke over the harbor at dawn.'
      )
      expect(relaunchPageErrors).toEqual([])
      expect(relaunchConsoleErrors).toEqual([])
    } finally {
      await relaunched.close()
    }
  })
})
