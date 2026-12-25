import { test, expect, _electron as electron } from '@playwright/test'
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  renameSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const appEntry = resolve(__dirname, '../out/main/index.js')

async function launchElectron(
  userDataDir: string
): Promise<Awaited<ReturnType<typeof electron.launch>>> {
  return electron.launch({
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
}

async function completeWizardAndCreateChapter(
  window: Awaited<ReturnType<Awaited<ReturnType<typeof electron.launch>>['firstWindow']>>,
  workspaceDir: string,
  chapterTitle: string
): Promise<void> {
  await window.waitForLoadState('domcontentloaded')
  await expect(window.getByText('Welcome to WritingTool')).toBeVisible()
  await window.getByRole('button', { name: 'Continue' }).click()
  await expect(window.getByText('Sync Setup')).toBeVisible()
  await window.locator('input').first().fill(workspaceDir)
  await window.getByRole('button', { name: 'Continue' }).click()
  await window.getByRole('button', { name: 'Launch WritingTool' }).click()
  await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()

  const seriesInput = window.getByPlaceholder('New series name')
  await seriesInput.fill('Safety Saga')
  await seriesInput.press('Enter')
  await expect(window.locator('select').first()).toContainText('Safety Saga')

  const bookInput = window.getByPlaceholder('New book title')
  await bookInput.fill('Book Safe')
  await bookInput.press('Enter')
  await expect(window.locator('select').nth(1)).toContainText('Book Safe')

  const chapterInput = window.getByPlaceholder('New chapter title')
  await chapterInput.fill(chapterTitle)
  await chapterInput.press('Enter')
  await expect(window.locator('.ProseMirror')).toBeVisible()
}

function findFirstChapterJsonPath(workspaceRoot: string): string {
  const seriesRoot = join(workspaceRoot, 'WritingTool', 'series')
  const [seriesId] = readdirSync(seriesRoot)
  const booksRoot = join(seriesRoot, seriesId, 'books')
  const [bookId] = readdirSync(booksRoot)
  const chaptersRoot = join(booksRoot, bookId, 'chapters')
  const [chapterFile] = readdirSync(chaptersRoot).filter((name) => name.endsWith('.json'))
  return join(chaptersRoot, chapterFile)
}

test.describe('Data safety E2E guarantees', () => {
  let userDataDir: string
  let workspaceDir: string

  test.beforeEach(() => {
    expect(existsSync(appEntry), 'Run `npm run build` before `npm run test:e2e`').toBe(true)
    userDataDir = mkdtempSync(join(tmpdir(), 'wt-ds-userdata-'))
    workspaceDir = mkdtempSync(join(tmpdir(), 'wt-ds-workspace-'))
  })

  test.afterEach(() => {
    rmSync(userDataDir, { recursive: true, force: true })
    rmSync(workspaceDir, { recursive: true, force: true })
  })

  test('flushes unsaved edits on window close without clicking Save and isolates undo history across chapters', async () => {
    const app1 = await launchElectron(userDataDir)
    try {
      const window = await app1.firstWindow()
      await completeWizardAndCreateChapter(window, workspaceDir, 'Chapter 1')

      // Type in Chapter 1 and save
      const editor = window.locator('.ProseMirror')
      await editor.click()
      await window.keyboard.type('First chapter opening line.')
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()

      // Create Chapter 2 and verify Undo does not leak Chapter 1 text
      const chapterInput = window.getByPlaceholder('New chapter title')
      await chapterInput.fill('Chapter 2')
      await chapterInput.press('Enter')
      await expect(window.locator('.ProseMirror')).toBeVisible()

      await window.locator('.ProseMirror').click()
      await window.keyboard.type('Second chapter unsaved before close.')
      await window.keyboard.press('Control+z')
      await expect(window.locator('.ProseMirror')).not.toContainText('First chapter opening line.')

      // Retype text WITHOUT pressing Ctrl+S, then close the window immediately
      await window.locator('.ProseMirror').click()
      await window.keyboard.type('Flushed automatically on close.')
      await expect(window.getByText('Unsaved changes')).toBeVisible()

      // Trigger real BrowserWindow close (exercises main close-flush handshake)
      await app1.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        win?.close()
      })
      await app1.waitForEvent('close')
    } finally {
      await app1.close().catch(() => undefined)
    }

    // Relaunch and confirm the unsaved text was flushed safely to disk
    const app2 = await launchElectron(userDataDir)
    try {
      const window = await app2.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await window.getByText('Chapter 2').first().click()
      await expect(window.locator('.ProseMirror')).toContainText('Flushed automatically on close.')
    } finally {
      await app2.close()
    }
  })

  test('detects external edit conflicts, creates checkpoints, previews and reversibly restores version history', async () => {
    const app = await launchElectron(userDataDir)
    try {
      const window = await app.firstWindow()
      await completeWizardAndCreateChapter(window, workspaceDir, 'Chapter 1')

      const editor = window.locator('.ProseMirror')
      await editor.click()
      await window.keyboard.type('Original baseline draft text.')
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()

      // Save a manual checkpoint in History modal
      await window.getByRole('button', { name: 'History' }).click()
      await window
        .getByPlaceholder('Optional checkpoint label (e.g., Before ending rewrite)')
        .fill('Baseline Checkpoint')
      await window.getByRole('button', { name: 'Save Checkpoint' }).click()
      await expect(window.getByText('Baseline Checkpoint')).toBeVisible()
      await window.getByRole('button', { name: 'Close' }).click()

      // Make a local edit FIRST (marks dirty & pauses background polling so test is 100% deterministic)
      await editor.click()
      await window.keyboard.type(' Local conflicting edit.')
      await expect(window.getByText('Unsaved changes')).toBeVisible()

      // Clicking the active chapter in sidebar while dirty must NOT wipe unsaved prose
      await window.getByText('Chapter 1').first().click()
      await expect(window.locator('.ProseMirror')).toContainText('Local conflicting edit.')

      // Simulate an external edit on disk (e.g. Google Drive sync or another device)
      const chapterPath = findFirstChapterJsonPath(workspaceDir)
      const diskJson = JSON.parse(readFileSync(chapterPath, 'utf-8')) as Record<string, unknown>
      diskJson.revision = ((diskJson.revision as number | undefined) ?? 0) + 1
      diskJson.updatedAt = new Date(Date.now() + 5000).toISOString()
      diskJson.content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'External device edited this chapter.' }]
          }
        ]
      }
      diskJson.wordCount = 5
      writeFileSync(chapterPath, `${JSON.stringify(diskJson, null, 2)}\n`, 'utf-8')

      // Press Ctrl+S -> conflict alert must appear and block silent overwrite
      await window.keyboard.press('Control+s')

      // Conflict alert must appear and block silent overwrite
      await expect(window.getByText('External edit conflict detected')).toBeVisible()
      await window.getByRole('button', { name: 'Keep My Version' }).click()
      await expect(window.getByText('External edit conflict detected')).not.toBeVisible()
      await expect(window.locator('.ProseMirror')).toContainText('Local conflicting edit.')

      // Restore back to Baseline Checkpoint via History modal
      await window.getByRole('button', { name: 'History' }).click()
      await window.getByText('Baseline Checkpoint').click()
      await expect(window.getByText('Original baseline draft text.').last()).toBeVisible()
      await window.getByRole('button', { name: 'Restore This Version' }).click()

      // Editor should revert to baseline text, and Pre-Restore snapshot should exist in History
      await expect(window.locator('.ProseMirror')).toContainText('Original baseline draft text.')
      await expect(window.locator('.ProseMirror')).not.toContainText('Local conflicting edit.')

      await window.getByRole('button', { name: 'History' }).click()
      await expect(window.getByText('Pre-Restore').first()).toBeVisible()
      await window.getByRole('button', { name: 'Close' }).click()
    } finally {
      await app.close()
    }
  })

  test('recovers gracefully when the workspace folder is moved on disk', async () => {
    const movedWorkspaceDir = `${workspaceDir}-moved`

    const app1 = await launchElectron(userDataDir)
    try {
      const window = await app1.firstWindow()
      await completeWizardAndCreateChapter(window, workspaceDir, 'Moved Chapter')
      const editor = window.locator('.ProseMirror')
      await editor.click()
      await window.keyboard.type('This prose survives a moved workspace folder.')
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()
    } finally {
      await app1.close()
    }

    // Move the entire workspace directory while the app is closed
    renameSync(workspaceDir, movedWorkspaceDir)

    const app2 = await launchElectron(userDataDir)
    try {
      const window = await app2.firstWindow()
      await window.waitForLoadState('domcontentloaded')

      // Dedicated recovery UI must appear instead of crashing or showing an empty workspace
      await expect(window.getByText('Workspace folder not found')).toBeVisible()

      // Selecting an unrelated empty directory must show a helpful error instead of silently creating an empty workspace
      const emptyDir = mkdtempSync(join(tmpdir(), 'wt-empty-dir-'))
      try {
        const relocateInput = window.locator('#relocate-path-input')
        await relocateInput.fill(emptyDir)
        await window.getByRole('button', { name: 'Locate Moved Folder' }).click()
        await expect(window.getByText(/No WritingTool workspace was found/)).toBeVisible()

        // Pointing to the moved workspace recovers all prose
        await relocateInput.fill(movedWorkspaceDir)
        await window.getByRole('button', { name: 'Locate Moved Folder' }).click()
      } finally {
        rmSync(emptyDir, { recursive: true, force: true })
      }

      await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()
      await window.getByText('Moved Chapter').first().click()
      await expect(window.locator('.ProseMirror')).toContainText(
        'This prose survives a moved workspace folder.'
      )
    } finally {
      await app2.close()
      rmSync(movedWorkspaceDir, { recursive: true, force: true })
    }

    // After workspace is deleted, clicking "Run Full Setup" must open SetupWizard (no redirect loop)
    const app3 = await launchElectron(userDataDir)
    try {
      const window = await app3.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('Workspace folder not found')).toBeVisible()
      await window.getByRole('button', { name: 'Run Full Setup' }).click()
      await expect(window.getByText('Welcome to WritingTool')).toBeVisible()
    } finally {
      await app3.close()
    }
  })
})
