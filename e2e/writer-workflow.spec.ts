import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync, existsSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const appEntry = resolve(__dirname, '../out/main/index.js')

test.describe('Writer workflow: connected Editor + Bible + Arc Planner, Search, Focus Mode, Goals, and Export', () => {
  let userDataDir: string
  let workspaceDir: string
  let exportDir: string

  test.beforeEach(() => {
    expect(existsSync(appEntry), 'Run `npm run build` before `npm run test:e2e`').toBe(true)
    userDataDir = mkdtempSync(join(tmpdir(), 'wt-wf-userdata-'))
    workspaceDir = mkdtempSync(join(tmpdir(), 'wt-wf-workspace-'))
    exportDir = mkdtempSync(join(tmpdir(), 'wt-wf-export-'))
  })

  test.afterEach(() => {
    rmSync(userDataDir, { recursive: true, force: true })
    rmSync(workspaceDir, { recursive: true, force: true })
    rmSync(exportDir, { recursive: true, force: true })
  })

  test('connects Arc Planner, Story Bible, and Chapter Editor; supports book search, focus mode, goals, and DOCX/EPUB/PDF export', async () => {
    const electronApp = await electron.launch({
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

      // Setup wizard
      await window.getByRole('button', { name: 'Continue' }).click()
      await window.locator('input').first().fill(workspaceDir)
      await window.getByRole('button', { name: 'Continue' }).click()
      await window.getByRole('button', { name: 'Launch WritingTool' }).click()
      await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()

      // Create Series & Book
      const seriesInput = window.getByPlaceholder('New series name')
      await seriesInput.fill('Harbor Chronicles')
      await seriesInput.press('Enter')
      await expect(window.locator('select').first()).toContainText('Harbor Chronicles')

      const bookInput = window.getByPlaceholder('New book title')
      await bookInput.fill('Storm Over Saltmere')
      await bookInput.press('Enter')
      await expect(window.locator('select').nth(1)).toContainText('Storm Over Saltmere')

      // 1. Add a Character in Series Story Bible
      await window.getByRole('button', { name: 'Add bible entry' }).click()
      await window.locator('#bible-name').fill('Captain Vane')
      await window.getByRole('button', { name: 'Save Entry' }).click()
      await expect(window.getByText('Captain Vane')).toBeVisible()

      // 2. Open Arc Planner, create an Arc with a planned chapter, and verify BiblePanel switching doesn't wipe it!
      await window.getByRole('button', { name: 'Arc Planner' }).click()
      await window.getByRole('button', { name: 'Add Arc' }).click()
      await window.locator('#arc-name-input').fill('Harbor Siege Arc')
      await window.locator('#arc-summary-input').fill('Defending the harbor against the fleet.')
      await window.getByRole('button', { name: 'Add Chapter' }).click()
      await window.getByPlaceholder('Chapter 6 - First Trial').fill('Arrival at Dawn')
      await window
        .getByPlaceholder('Key beats, conflict, or turning point in this chapter.')
        .fill('Captain Vane spots the black sails on the horizon.')
      await window.getByRole('button', { name: 'Save Arc' }).click()
      await expect(window.getByText('Harbor Siege Arc')).toBeVisible()

      // Toggle Series/Book in right BiblePanel -> ArcPlanner must stay intact!
      await window.getByRole('button', { name: 'Book', exact: true }).click()
      await window.getByRole('button', { name: 'Series', exact: true }).click()
      await expect(window.getByText('Harbor Siege Arc')).toBeVisible()
      await expect(window.getByRole('button', { name: 'Captain Vane', exact: true })).toBeVisible()

      // 3. Create & Link real Chapter directly from Arc Planner
      await window.getByRole('button', { name: 'Create & Link Draft' }).click()
      const editor = window.locator('.ProseMirror')
      await expect(editor).toBeVisible()

      // Open Notes & Arc drawer and confirm linked Arc summary is displayed
      await window.getByRole('button', { name: /Notes & Arc/ }).click()
      await expect(window.getByText(/Harbor Siege Arc — Arrival at Dawn/)).toBeVisible()
      await expect(window.getByText('Captain Vane spots the black sails on the horizon.')).toBeVisible()

      // Type prose mentioning Captain Vane and verify Cmd/Ctrl+B bold works (not hijacked by Bible panel)!
      await editor.click()
      await window.keyboard.type('Captain Vane stood at the ')
      await window.keyboard.press('Control+b')
      await window.keyboard.type('lighthouse')
      await window.keyboard.press('Control+b')
      await window.keyboard.type(' as the storm broke.')
      await expect(editor.locator('strong')).toContainText('lighthouse')
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()

      // Test in-chapter Find & Replace handles plain text with angle brackets safely (no HTML stripping)
      await window.keyboard.press('Control+f')
      await window.getByRole('textbox', { name: 'Find in chapter' }).fill('storm')
      await window.getByRole('textbox', { name: 'Replace in chapter' }).fill('<System Storm>')
      await window.getByRole('button', { name: 'Replace', exact: true }).click()
      await expect(editor).toContainText('<System Storm>')
      await window.getByRole('button', { name: 'Close find bar' }).click()
      await window.keyboard.press('Control+s')
      await expect(window.getByText('Saved')).toBeVisible()

      await window.getByRole('button', { name: /Mentioned in this chapter/ }).click()
      await expect(window.getByText('Captain Vane').first()).toBeVisible()

      // 4. Focus Mode: Escape closes in-chapter Find bar FIRST without exiting Focus Mode, then second Escape exits Focus Mode
      await window.getByRole('button', { name: 'Focus', exact: true }).click()
      await expect(window.getByRole('button', { name: 'Exit Focus Mode' })).toBeVisible()
      await window.keyboard.press('Control+f')
      await expect(window.getByLabel('Find in chapter')).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(window.getByLabel('Find in chapter')).not.toBeVisible()
      await expect(window.getByRole('button', { name: 'Exit Focus Mode' })).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(window.getByRole('button', { name: 'Dashboard' })).toBeVisible()

      // 5. Book-wide Search modal finds both chapter & Story Bible entry
      await window.getByRole('button', { name: 'Search Book' }).click()
      await window.getByLabel('Search book query').fill('Captain Vane')
      await expect(window.getByText('Chapters (1)')).toBeVisible()
      await expect(window.getByText('Story Bible (2)')).toBeVisible()
      await window.getByRole('button', { name: 'Close' }).click()

      // 6. Editable Book Goal on Dashboard
      await window.getByRole('button', { name: 'Dashboard' }).click()
      await window.getByRole('button', { name: /Book Details & Goal/ }).click()
      await window.locator('#book-goal-edit').fill('50000')
      await window.getByRole('button', { name: 'Save Book Details' }).click()
      await expect(window.getByText(/50[,.]?000/)).toBeVisible()

      // 7. End-to-end DOCX, EPUB, and real Electron printToPDF export!
      const ids = await window.evaluate(async () => {
        const snap = await window.api.workspace.load()
        return { seriesId: snap.series[0].id, bookId: snap.books[0].id }
      })

      const docxPath = join(exportDir, 'storm.docx')
      const epubPath = join(exportDir, 'storm.epub')
      const pdfPath = join(exportDir, 'storm.pdf')

      const exportResults = await window.evaluate(
        async ({ seriesId, bookId, docxPath: d, epubPath: e, pdfPath: p }) => {
          const rDocx = await window.api.books.export({
            seriesId,
            bookId,
            format: 'docx',
            outputPath: d,
            author: 'Test Author'
          })
          const rEpub = await window.api.books.export({
            seriesId,
            bookId,
            format: 'epub',
            outputPath: e,
            author: 'Test Author'
          })
          const rPdf = await window.api.books.export({
            seriesId,
            bookId,
            format: 'pdf',
            outputPath: p,
            author: 'Test Author'
          })
          return { rDocx, rEpub, rPdf }
        },
        { ...ids, docxPath, epubPath, pdfPath }
      )

      expect(exportResults.rDocx.canceled).toBe(false)
      expect(exportResults.rEpub.canceled).toBe(false)
      expect(exportResults.rPdf.canceled).toBe(false)

      expect(readFileSync(docxPath).subarray(0, 4).toString('binary')).toBe('PK\x03\x04')
      const epubBuf = readFileSync(epubPath)
      expect(epubBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04')
      expect(epubBuf.includes(Buffer.from('application/epub+zip'))).toBe(true)

      const pdfBuf = readFileSync(pdfPath)
      expect(pdfBuf.subarray(0, 5).toString('utf-8')).toBe('%PDF-')
      expect(statSync(pdfPath).size).toBeGreaterThan(1000)

      expect(pageErrors).toEqual([])
      expect(consoleErrors).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
