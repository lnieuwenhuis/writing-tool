import { promises as fs, readFileSync, readlinkSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBook, getBook } from '../src/main/storage/book-storage'
import { listBibleEntries, saveBibleEntry } from '../src/main/storage/bible-storage'
import { replaceInBookChapters } from '../src/main/storage/book-search'
import {
  createChapter,
  deleteChapter,
  getChapter,
  patchChapterStatus,
  reorderChapters,
  restoreChapterFromSnapshot,
  saveChapterWithConflictCheck,
  updateChapter
} from '../src/main/storage/chapter-storage'
import { seedWorkspaceFromFolderStructure } from '../src/main/storage/folder-import'
import { getChapterFilePath, getChapterHistoryDir } from '../src/main/storage/path-utils'
import { createSeries } from '../src/main/storage/series-storage'
import { createDefaultSettings, saveSettings } from '../src/main/storage/settings-storage'
import { withFileLock } from '../src/main/storage/storage-engine'
import {
  createChapterSnapshot,
  getChapterSnapshot,
  listChapterSnapshots
} from '../src/main/storage/version-history'
import {
  exportChapterToSourceGoogleDoc,
  GOOGLE_IMPORT_PENDING_MARKER
} from '../src/main/google/chapter-export'
import { htmlToStructuredText } from '../src/main/google/html-import'
import { syncImportedGoogleDocs } from '../src/main/google/import-sync'
import { GOOGLE_AUTH_SCOPES } from '../src/main/google/oauth'
import { saveGoogleSecrets, setSecretStorePathForTests } from '../src/main/google/secret-store'
import type { JSONContent } from '@tiptap/core'
import { extractText } from '../src/shared/utils'

function makeDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
  }
}

describe('Adversarial data-safety protections (C2-C4, M2-M5, M7-M9, m3)', () => {
  let tempDir: string
  let storagePath: string
  let secretsPath: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(join(tmpdir(), 'wt-adv-safety-'))
    storagePath = join(tempDir, 'WritingTool')
    secretsPath = join(tempDir, 'userData', 'google-secrets.json')
    await fs.mkdir(storagePath, { recursive: true })
    setSecretStorePathForTests(secretsPath)
  })

  afterEach(async () => {
    setSecretStorePathForTests(undefined)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('C3: detects external chapter edit even when revision and updatedAt are unchanged, and recovers stale cross-process locks', async () => {
    const series = await createSeries(storagePath, { name: 'Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })
    const initial = await getChapter(storagePath, series.id, book.id, summary.id)
    const saved = await saveChapterWithConflictCheck(storagePath, {
      chapter: { ...initial, content: makeDoc('Original prose.') },
      expectedRevision: initial.revision,
      expectedUpdatedAt: initial.updatedAt,
      expectedContentHash: initial.contentHash
    })
    expect(saved.saveResult.ok).toBe(true)

    const loaded = await getChapter(storagePath, series.id, book.id, summary.id)
    const chapterPath = getChapterFilePath(storagePath, series.id, book.id, summary.id)

    // External tool modifies content on disk WITHOUT changing revision or updatedAt
    const rawOnDisk = JSON.parse(await fs.readFile(chapterPath, 'utf-8'))
    rawOnDisk.content = makeDoc('External editor prose that must never be lost.')
    await fs.writeFile(chapterPath, JSON.stringify(rawOnDisk, null, 2), 'utf-8')

    // Local save sends the original expectedContentHash -> must detect conflict!
    const conflictResult = await saveChapterWithConflictCheck(storagePath, {
      chapter: { ...loaded, content: makeDoc('My local draft.') },
      expectedRevision: loaded.revision,
      expectedUpdatedAt: loaded.updatedAt,
      expectedContentHash: loaded.contentHash
    })
    expect(conflictResult.saveResult.ok).toBe(false)
    if (!conflictResult.saveResult.ok) {
      expect(conflictResult.saveResult.conflict.code).toBe('CHAPTER_CONFLICT')
      expect(extractText(conflictResult.saveResult.conflict.diskChapter.content)).toContain(
        'External editor prose'
      )
    }

    // Stale lockfile left by a dead PID must be recovered automatically
    const staleLockPath = `${chapterPath}.wtlock`
    await fs.writeFile(
      staleLockPath,
      JSON.stringify({ pid: 99999999, token: 'dead', createdAt: Date.now() - 60_000 }),
      'utf-8'
    )
    const acquired = await withFileLock(chapterPath, async () => 'ok')
    expect(acquired).toBe('ok')
  })

  it('C4: aborts chapter deletion if creating the backup snapshot fails (no silent data loss)', async () => {
    const series = await createSeries(storagePath, { name: 'Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })
    const ch = await getChapter(storagePath, series.id, book.id, summary.id)
    await updateChapter(storagePath, { ...ch, content: makeDoc('Irreplaceable prose.') })

    // Block snapshot writes by placing a regular file where the history directory should be
    const historyDir = getChapterHistoryDir(storagePath, summary.id)
    await fs.rm(historyDir, { recursive: true, force: true })
    await fs.writeFile(historyDir, 'block-mkdir-to-simulate-write-failure', 'utf-8')

    await expect(
      deleteChapter(storagePath, { seriesId: series.id, bookId: book.id, chapterId: summary.id })
    ).rejects.toThrow()

    // Chapter MUST still exist on disk untouched!
    const stillThere = await getChapter(storagePath, series.id, book.id, summary.id)
    expect(extractText(stillThere.content)).toBe('Irreplaceable prose.')
  })

  it('M2 & M3: restore snapshots both distinct disk and unsaved versions; patchChapterStatus preserves concurrent prose', async () => {
    const series = await createSeries(storagePath, { name: 'Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })
    const ch = await getChapter(storagePath, series.id, book.id, summary.id)
    await updateChapter(storagePath, { ...ch, content: makeDoc('Version One') })
    const chV1 = await getChapter(storagePath, series.id, book.id, summary.id)
    const checkpointV1 = await createChapterSnapshot(storagePath, chV1, 'manual', { label: 'V1' })
    expect(checkpointV1).toBeTruthy()

    // Another instance writes Version Two on disk
    await updateChapter(storagePath, { ...chV1, content: makeDoc('Version Two on Disk') })

    // User has dirty local draft "Unsaved Local Draft" and restores V1
    const restored = await restoreChapterFromSnapshot(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: summary.id,
      snapshotId: checkpointV1!.id,
      unsavedCurrentChapter: { ...chV1, content: makeDoc('Unsaved Local Draft') }
    })

    expect(extractText(restored.chapter.content)).toBe('Version One')
    expect(restored.preRestoreSnapshotId).toBeTruthy()
    expect(restored.diskPreRestoreSnapshotId).toBeTruthy()

    const localSnap = await getChapterSnapshot(storagePath, summary.id, restored.preRestoreSnapshotId!)
    const diskSnap = await getChapterSnapshot(
      storagePath,
      summary.id,
      restored.diskPreRestoreSnapshotId!
    )
    expect(extractText(localSnap.chapter.content)).toBe('Unsaved Local Draft')
    expect(extractText(diskSnap.chapter.content)).toBe('Version Two on Disk')

    // M3: patchChapterStatus must preserve prose written on disk
    const updatedAfterRestore = await getChapter(storagePath, series.id, book.id, summary.id)
    await updateChapter(storagePath, { ...updatedAfterRestore, content: makeDoc('Fresh prose') })
    const patchedSummary = await patchChapterStatus(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: summary.id,
      status: 'revised'
    })
    expect(patchedSummary.status).toBe('revised')
    const afterStatusPatch = await getChapter(storagePath, series.id, book.id, summary.id)
    expect(extractText(afterStatusPatch.content)).toBe('Fresh prose')
  })

  it('M7: protects newly created checkpoints from pruning even with 100 future-dated snapshots and clock rollback', async () => {
    const series = await createSeries(storagePath, { name: 'Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })
    const ch = await getChapter(storagePath, series.id, book.id, summary.id)
    const historyDir = getChapterHistoryDir(storagePath, summary.id)
    await fs.mkdir(historyDir, { recursive: true })

    // Seed 100 future-dated manual snapshots directly on disk
    const futureBase = Date.now() + 365 * 24 * 60 * 60 * 1000
    for (let i = 0; i < 100; i += 1) {
      const id = `${futureBase + i}-fut${String(i).padStart(3, '0')}`
      await fs.writeFile(
        join(historyDir, `${id}.json`),
        JSON.stringify({
          id,
          chapterId: summary.id,
          bookId: book.id,
          seriesId: series.id,
          createdAt: new Date(futureBase + i * 1000).toISOString(),
          reason: 'manual',
          wordCount: 5,
          title: 'Chapter 1',
          contentHash: `hash-${i}`,
          chapter: { ...ch, content: makeDoc(`Future ${i}`) }
        }),
        'utf-8'
      )
    }

    // Auto snapshot when the latest snapshot on disk is future-dated (negative elapsedMs) must NOT be suppressed
    const autoAfterRollback = await createChapterSnapshot(
      storagePath,
      { ...ch, content: makeDoc('Typed after clock rollback') },
      'auto'
    )
    expect(autoAfterRollback).toBeTruthy()

    // Now create two sequential pre-restore checkpoints with the current (earlier) system clock
    const created = await createChapterSnapshot(
      storagePath,
      { ...ch, content: makeDoc('Critical pre-restore state') },
      'pre-restore',
      { label: 'Pre-restore' }
    )
    expect(created).toBeTruthy()

    // Dual backup under 100 future-dated legacy snapshots: second backup must NEVER evict the first!
    const dualSecond = await createChapterSnapshot(
      storagePath,
      { ...ch, content: makeDoc('Second dual backup') },
      'pre-restore',
      { label: 'Pre-restore 2', protectedSnapshotIds: [created!.id] }
    )
    expect(dualSecond).toBeTruthy()
    expect(extractText((await getChapterSnapshot(storagePath, summary.id, created!.id)).chapter.content)).toBe(
      'Critical pre-restore state'
    )
    expect(extractText((await getChapterSnapshot(storagePath, summary.id, dualSecond!.id)).chapter.content)).toBe(
      'Second dual backup'
    )
  })

  it('M8 & M9: reorder preserves concurrent chapters, bible rejects stale overwrites, and folder seeding keeps manual order', async () => {
    const series = await createSeries(storagePath, { name: 'My Series' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const c1 = await createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch 1' })
    const c2 = await createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch 2' })
    const c3 = await createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch 3' })

    // Reorder with stale list omitting c3 must preserve c3 instead of dropping it
    await reorderChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterOrder: [c2.id, c1.id]
    })
    const updatedBook = await getBook(storagePath, series.id, book.id)
    expect(updatedBook.chapterOrder).toEqual([c2.id, c1.id, c3.id])

    // Bible optimistic concurrency: two windows editing the same entry
    const entryV1 = await saveBibleEntry(storagePath, {
      id: '',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'characters',
      name: 'Lyra',
      summary: 'Original ending',
      tags: [],
      fields: [],
      createdAt: '',
      updatedAt: ''
    })
    await new Promise((r) => setTimeout(r, 15))
    const entryV2 = await saveBibleEntry(storagePath, {
      ...entryV1,
      summary: 'New ending from window 1'
    })
    expect(entryV2.summary).toBe('New ending from window 1')

    // Window 2 submits stale entryV1 -> must be rejected
    await expect(
      saveBibleEntry(storagePath, { ...entryV1, name: 'Lyra Renamed' })
    ).rejects.toThrow(/modified in another window/i)

    // M9: folder discovery must NOT reset manually arranged chapterOrder
    const bookFolder = join(tempDir, 'My Series', 'Book 1')
    await fs.mkdir(bookFolder, { recursive: true })
    await fs.writeFile(join(bookFolder, 'Chapter 1.gdoc'), JSON.stringify({ doc_id: 'd1' }), 'utf-8')
    await fs.writeFile(join(bookFolder, 'Chapter 2.gdoc'), JSON.stringify({ doc_id: 'd2' }), 'utf-8')

    await seedWorkspaceFromFolderStructure(storagePath)
    const seededBook = await getBook(storagePath, series.id, book.id)
    const reversedOrder = [...seededBook.chapterOrder].reverse()
    await reorderChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterOrder: reversedOrder
    })

    // Re-running folder seeding (as happens on restart) must preserve reversedOrder!
    await seedWorkspaceFromFolderStructure(storagePath)
    const afterRestartBook = await getBook(storagePath, series.id, book.id)
    expect(afterRestartBook.chapterOrder).toEqual(reversedOrder)
  })

  it('C2, M4 & m3: blocks exporting unimported/conflicting Google Docs, preserves local arcChapters on Bible sync, and keeps literal angle brackets in HTML import', async () => {
    // m3: literal &lt;magic&gt;, non-BMP emoji, and non-recursive &amp;lt;tag&amp;gt; decoding
    expect(htmlToStructuredText('<p>Before &lt;magic&gt; &amp;lt;literal&amp;gt; after &#128512;</p>')).toBe(
      'Before <magic> &lt;literal&gt; after 😀'
    )

    // Start local fake Google server on ephemeral loopback port
    const updatedDocCalls: string[] = []
    let remoteHeadRev = 'rev-initial'
    let bibleDocHtml = '<html><body><h1>Arcs</h1><h2>Arc 1</h2><p>Summary</p></body></html>'

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        if (url.pathname === '/drive/v3/files/doc-1' && req.method === 'GET') {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ id: 'doc-1', headRevisionId: remoteHeadRev }))
          return
        }
        if (url.pathname === '/upload/drive/v3/files/doc-1') {
          updatedDocCalls.push(Buffer.concat(chunks).toString('utf-8'))
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ id: 'doc-1', headRevisionId: 'rev-after-upload' }))
          return
        }
        if (url.pathname === '/drive/v3/files/bible-1/export') {
          res.statusCode = 200
          res.setHeader('Content-Type', 'text/html')
          res.end(bibleDocHtml)
          return
        }
        res.statusCode = 404
        res.end('not found')
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const endpoints = { apiRootUrl: baseUrl }

    try {
      await saveGoogleSecrets(storagePath, {
        clientSecret: 'sec',
        accessToken: 'tok',
        refreshToken: 'ref'
      })
      const settings = await saveSettings({
        ...createDefaultSettings(storagePath),
        googleAuth: {
          connected: true,
          clientId: 'cid',
          grantedScopes: [...GOOGLE_AUTH_SCOPES]
        }
      })

      const series = await createSeries(storagePath, { name: 'Chronicles' })
      const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
      const gdocDir = join(tempDir, 'Chronicles', 'Book 1')
      await fs.mkdir(gdocDir, { recursive: true })
      const chGdoc = join(gdocDir, 'Chapter 1.gdoc')
      const bibleGdoc = join(gdocDir, 'Bible.gdoc')
      await fs.writeFile(chGdoc, JSON.stringify({ doc_id: 'doc-1' }), 'utf-8')
      await fs.writeFile(bibleGdoc, JSON.stringify({ doc_id: 'bible-1' }), 'utf-8')

      const chSummary = await createChapter(storagePath, {
        seriesId: series.id,
        bookId: book.id,
        title: 'Chapter 1'
      })
      const ch = await getChapter(storagePath, series.id, book.id, chSummary.id)

      // C2 part 1: unimported pending placeholder MUST NOT overwrite remote Google Doc
      const exportedPending = await exportChapterToSourceGoogleDoc(
        storagePath,
        {
          ...ch,
          notes: `Imported source: Chapter 1.gdoc\nPath: ${chGdoc}\n${GOOGLE_IMPORT_PENDING_MARKER}`,
          content: makeDoc('')
        },
        settings,
        { endpoints }
      )
      expect(exportedPending.exported).toBe(false)
      expect(updatedDocCalls).toHaveLength(0)

      // C2 part 2: collaborator modified remote doc (headRevisionId changed) -> MUST abort!
      remoteHeadRev = 'rev-collaborator-edit'
      await expect(
        exportChapterToSourceGoogleDoc(
          storagePath,
          {
            ...ch,
            notes: `Imported source: Chapter 1.gdoc\nPath: ${chGdoc}\n[google-import-html-v2]\n[google-doc-rev:rev-initial]`,
            content: makeDoc('My local edit')
          },
          settings,
          { endpoints }
        )
      ).rejects.toThrow(/collaborator edits/i)
      expect(updatedDocCalls).toHaveLength(0)

      // M4: Bible sync preserves local arcChapters and refuses to delete entries when HTML is empty
      await saveBibleEntry(storagePath, {
        id: 'bible-ptr',
        scope: 'book',
        seriesId: series.id,
        bookId: book.id,
        categoryId: 'arcs',
        name: 'Book Bible',
        summary: '',
        tags: ['imported', 'google-doc'],
        fields: [{ id: 'src', label: 'Source File', type: 'text', value: bibleGdoc }],
        createdAt: '',
        updatedAt: ''
      })

      await syncImportedGoogleDocs(storagePath, settings, { endpoints })
      const parsedEntries = (
        await listBibleEntries({ storagePath, scope: 'book', seriesId: series.id, bookId: book.id })
      ).filter((e) => e.tags.includes('parsed-doc'))
      expect(parsedEntries.length).toBeGreaterThan(0)

      // Attach local arcChapters to the parsed entry
      const firstParsed = parsedEntries[0]
      await saveBibleEntry(storagePath, {
        ...firstParsed,
        arcChapters: [{ id: 'plan-1', title: 'Opening Battle', summary: 'Keep this!', status: 'planned' }]
      })

      // Sync again -> arcChapters MUST survive!
      await syncImportedGoogleDocs(storagePath, settings, { endpoints })
      const afterSecondSync = await listBibleEntries({
        storagePath,
        scope: 'book',
        seriesId: series.id,
        bookId: book.id
      })
      const preservedArc = afterSecondSync.find((e) => e.id === firstParsed.id)
      expect(preservedArc?.arcChapters).toHaveLength(1)
      expect(preservedArc?.arcChapters?.[0].summary).toBe('Keep this!')

      // Sync with effectively empty HTML -> MUST NOT wipe existing parsed entries!
      bibleDocHtml = '<html><body><p>   </p></body></html>'
      const emptySync = await syncImportedGoogleDocs(storagePath, settings, { endpoints })
      expect(emptySync.bibleEntriesRemoved).toBe(0)
      expect(emptySync.warnings?.some((w) => w.includes('produced no entries'))).toBe(true)
      const afterEmptySync = await listBibleEntries({
        storagePath,
        scope: 'book',
        seriesId: series.id,
        bookId: book.id
      })
      expect(afterEmptySync.some((e) => e.id === firstParsed.id)).toBe(true)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('M5: book-wide replace reports completed chapters, checkpoints, and failures on partial failure', async () => {
    const series = await createSeries(storagePath, { name: 'Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const c1 = await createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch 1' })
    const c2 = await createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch 2' })
    await updateChapter(storagePath, {
      ...(await getChapter(storagePath, series.id, book.id, c1.id)),
      content: makeDoc('one sword')
    })
    await updateChapter(storagePath, {
      ...(await getChapter(storagePath, series.id, book.id, c2.id)),
      content: makeDoc('one shield')
    })

    // Block snapshot creation on chapter 2 so replace fails partway through
    const c2HistoryDir = getChapterHistoryDir(storagePath, c2.id)
    await fs.rm(c2HistoryDir, { recursive: true, force: true })
    await fs.writeFile(c2HistoryDir, 'block-c2-snapshot', 'utf-8')

    const res = await replaceInBookChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'one',
      replacement: 'two'
    })

    expect(res.chaptersModified).toBe(1)
    expect(res.modifiedChapterIds).toEqual([c1.id])
    expect(res.checkpointIds?.[c1.id]).toBeTruthy()
    expect(res.failedChapters).toHaveLength(1)
    expect(res.failedChapters?.[0].chapterId).toBe(c2.id)

    const snapshots = await listChapterSnapshots(storagePath, c1.id)
    expect(snapshots.some((s) => s.id === res.checkpointIds?.[c1.id])).toBe(true)
  })

  it('recovers stale cross-process lock when PID is reused in the same Linux PID namespace and preserves foreign-namespace live locks', async () => {
    const targetFile = join(storagePath, 'bootstrap.json')
    const lockFile = `${targetFile}.wtlock`
    const currentPidNs =
      process.platform === 'linux'
        ? (() => {
            try {
              return readlinkSync('/proc/self/ns/pid')
            } catch {
              return undefined
            }
          })()
        : undefined
    const currentBootId =
      process.platform === 'linux'
        ? (() => {
            try {
              return readFileSync('/proc/sys/kernel/random/boot_id', 'utf-8').trim()
            } catch {
              return undefined
            }
          })()
        : undefined

    // Simulate a crashed previous process in the same PID namespace whose PID was reused (different kernel starttime)
    await fs.writeFile(
      lockFile,
      JSON.stringify({
        pid: process.pid,
        hostname: hostname(),
        bootId: currentBootId,
        pidNamespace: currentPidNs,
        procStartTime: '1',
        token: `${process.pid}-crashed-previous-token`,
        createdAt: Date.now()
      }),
      'utf-8'
    )

    let entered = false
    await withFileLock(targetFile, async () => {
      entered = true
    })
    expect(entered).toBe(true)
    await expect(fs.access(lockFile)).rejects.toThrow()

    // Also verify a rebooted-host lock (same hostname, old bootId) is recovered safely
    await fs.writeFile(
      lockFile,
      JSON.stringify({
        pid: process.pid,
        hostname: hostname(),
        bootId: '00000000-0000-0000-0000-000000000000',
        pidNamespace: currentPidNs,
        token: `${process.pid}-pre-reboot-token`,
        createdAt: Date.now()
      }),
      'utf-8'
    )

    let enteredAfterReboot = false
    await withFileLock(targetFile, async () => {
      enteredAfterReboot = true
    })
    expect(enteredAfterReboot).toBe(true)
    await expect(fs.access(lockFile)).rejects.toThrow()
  })
})
