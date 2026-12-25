import { mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC } from '@shared/types'
import {
  clearRecordedHealthIssues,
  getRecordedHealthIssues,
  readExternalJson,
  readJson,
  withFileLock,
  writeJsonAtomic
} from '@main/storage/storage-engine'
import { getChapterFilePath, getBibleEntryPath } from '@main/storage/path-utils'
import { createSeries, listSeries } from '@main/storage/series-storage'
import { createBook, listBooks, reorderSeriesBooks } from '@main/storage/book-storage'
import {
  createChapter,
  getChapter,
  listChapters,
  restoreChapterFromSnapshot,
  saveChapterWithConflictCheck
} from '@main/storage/chapter-storage'
import { listBibleEntries, saveBibleEntry, deleteBibleEntry } from '@main/storage/bible-storage'
import { recordWordsWritten, listRecentSessions } from '@main/storage/session-storage'
import {
  createChapterSnapshot,
  getChapterSnapshot,
  listChapterSnapshots
} from '@main/storage/version-history'

function docWithText(text: string): typeof EMPTY_DOC {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }]
      }
    ]
  }
}

describe('data safety & storage durability', () => {
  let storagePath: string

  beforeEach(() => {
    storagePath = mkdtempSync(join(tmpdir(), 'wt-safety-'))
    clearRecordedHealthIssues()
  })

  afterEach(() => {
    rmSync(storagePath, { recursive: true, force: true })
  })

  it('performs atomic writes without temp-file collisions or orphaned .tmp files', async () => {
    const filePath = join(storagePath, 'concurrent.json')

    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        writeJsonAtomic(filePath, { index, text: `payload-${index}` })
      )
    )

    const parsed = await readJson<{ index: number; text: string }>(filePath)
    expect(typeof parsed.index).toBe('number')
    expect(parsed.text).toBe(`payload-${parsed.index}`)

    const leftoverTmp = readdirSync(storagePath).filter((name) => name.endsWith('.tmp'))
    expect(leftoverTmp).toEqual([])
  })

  it('quarantines corrupt JSON files into .corrupt.*.bak and records a health warning', async () => {
    const corruptPath = join(storagePath, 'broken.json')
    writeFileSync(corruptPath, '{ "broken": true, ', 'utf-8')

    const fallbackResult = await readJson<{ ok: boolean }>(corruptPath, { ok: false })
    expect(fallbackResult).toEqual({ ok: false })

    // Repeated reads of the same path must not create additional .corrupt backups (no quarantine storm).
    const secondRead = await readJson<{ ok: boolean }>(corruptPath, { ok: false })
    expect(secondRead).toEqual({ ok: false })

    const backups = readdirSync(storagePath).filter((name) => name.includes('.corrupt.'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(storagePath, backups[0]), 'utf-8')).toBe('{ "broken": true, ')

    const issues = getRecordedHealthIssues()
    expect(issues).toHaveLength(1)
    expect(issues[0].kind).toBe('corrupt-file')
    expect(issues[0].backupPath).toBe(join(storagePath, backups[0]))
  })

  it('never deletes unrelated bible entries when saving an entry with empty id or suffix-matching id', async () => {
    const series = await createSeries(storagePath, { name: 'Chronicles' })
    const now = new Date().toISOString()

    const first = await saveBibleEntry(storagePath, {
      id: 'hero-abc',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'characters',
      name: 'Lyra',
      tags: ['protagonist'],
      fields: [],
      createdAt: now,
      updatedAt: now
    })

    // Regression: empty id (used by folder-import) previously matched endsWith('.json') and deleted `first`!
    const imported = await saveBibleEntry(storagePath, {
      id: '',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'world',
      name: 'World Lore',
      tags: ['imported'],
      fields: [],
      createdAt: now,
      updatedAt: now
    })

    // Suffix-matching ID ('abc' vs 'hero-abc') must also never collide or delete `first`.
    const suffixEntry = await saveBibleEntry(storagePath, {
      id: 'abc',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'locations',
      name: 'Harbor',
      tags: [],
      fields: [],
      createdAt: now,
      updatedAt: now
    })

    const entries = await listBibleEntries({ storagePath, scope: 'series', seriesId: series.id })
    expect(entries.map((entry) => entry.id).sort()).toEqual(
      [first.id, imported.id, suffixEntry.id].sort()
    )

    // Moving category preserves entry and removes old category file cleanly.
    const moved = await saveBibleEntry(storagePath, {
      ...first,
      categoryId: 'factions'
    })
    expect(
      existsSync(getBibleEntryPath(storagePath, 'series', series.id, undefined, 'characters', moved.id))
    ).toBe(false)
    expect(
      existsSync(getBibleEntryPath(storagePath, 'series', series.id, undefined, 'factions', moved.id))
    ).toBe(true)

    await deleteBibleEntry({
      storagePath,
      scope: 'series',
      seriesId: series.id,
      entryId: suffixEntry.id
    })
    const remaining = await listBibleEntries({ storagePath, scope: 'series', seriesId: series.id })
    expect(remaining.map((entry) => entry.id).sort()).toEqual([first.id, imported.id].sort())
  })

  it('serializes concurrent session word counts and book/chapter order updates without lost writes', async () => {
    const series = await createSeries(storagePath, { name: 'Ordered Saga' })

    const createdBooks = await Promise.all([
      createBook(storagePath, { seriesId: series.id, title: 'Zeta' }),
      createBook(storagePath, { seriesId: series.id, title: 'Alpha' }),
      createBook(storagePath, { seriesId: series.id, title: 'Middle' })
    ])
    const listedBooks = await listBooks(storagePath, series.id)
    expect(listedBooks).toHaveLength(3)
    expect(listedBooks.map((book) => book.id)).toEqual(createdBooks.map((book) => book.id))

    const book = createdBooks[0]
    const createdChapters = await Promise.all([
      createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch Z' }),
      createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch A' }),
      createChapter(storagePath, { seriesId: series.id, bookId: book.id, title: 'Ch M' })
    ])
    const listedChapters = await listChapters(storagePath, series.id, book.id)
    expect(listedChapters.map((ch) => ch.id)).toEqual(createdChapters.map((ch) => ch.id))

    // Concurrent session writes should sum deterministically.
    await Promise.all(
      Array.from({ length: 15 }, (_, index) =>
        recordWordsWritten(storagePath, {
          seriesId: series.id,
          bookId: book.id,
          chapterId: createdChapters[0].id,
          wordsAdded: index + 1
        })
      )
    )
    const sessions = await listRecentSessions(storagePath, 7)
    expect(sessions).toHaveLength(1)
    expect(sessions[0].wordsWritten).toBe(120)
    expect(sessions[0].sessionsLog).toHaveLength(15)
  })

  it('detects external edit conflicts, snapshots both versions, and preserves both safely', async () => {
    const series = await createSeries(storagePath, { name: 'Conflict Test' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })

    const loadedByWindowA = await getChapter(storagePath, series.id, book.id, summary.id)

    // External device / another process saves a new version to disk
    const externalSave = await saveChapterWithConflictCheck(storagePath, {
      chapter: {
        ...loadedByWindowA,
        content: docWithText('External device edit from laptop.')
      },
      expectedRevision: loadedByWindowA.revision,
      expectedUpdatedAt: loadedByWindowA.updatedAt
    })
    expect(externalSave.saveResult.ok).toBe(true)

    // Window A tries to save its stale copy with different text
    const conflictAttempt = await saveChapterWithConflictCheck(storagePath, {
      chapter: {
        ...loadedByWindowA,
        content: docWithText('Local unsaved prose written on desktop.')
      },
      expectedRevision: loadedByWindowA.revision,
      expectedUpdatedAt: loadedByWindowA.updatedAt
    })

    expect(conflictAttempt.saveResult.ok).toBe(false)
    if (conflictAttempt.saveResult.ok) {
      throw new Error('Expected conflict')
    }

    expect(conflictAttempt.saveResult.conflict.code).toBe('CHAPTER_CONFLICT')
    expect(conflictAttempt.saveResult.conflict.localSnapshotId).toBeTruthy()
    expect(conflictAttempt.saveResult.conflict.remoteSnapshotId).toBeTruthy()

    // Disk must still hold the external version (not silently overwritten)
    const diskChapter = await getChapter(storagePath, series.id, book.id, summary.id)
    expect(diskChapter.wordCount).toBe(5)

    // Both versions must be recoverable from version history
    const localSnap = await getChapterSnapshot(
      storagePath,
      summary.id,
      conflictAttempt.saveResult.conflict.localSnapshotId!
    )
    expect(localSnap.reason).toBe('conflict-local')
    expect(localSnap.wordCount).toBe(6)

    // Force-resolving with local version succeeds cleanly
    const forced = await saveChapterWithConflictCheck(storagePath, {
      chapter: {
        ...loadedByWindowA,
        content: docWithText('Local unsaved prose written on desktop.')
      },
      force: true
    })
    expect(forced.saveResult.ok).toBe(true)
  })

  it('creates deduplicated version snapshots and restores reversibly with pre-restore backup', async () => {
    const series = await createSeries(storagePath, { name: 'History Test' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })

    const initial = await getChapter(storagePath, series.id, book.id, summary.id)
    await saveChapterWithConflictCheck(storagePath, {
      chapter: {
        ...initial,
        content: docWithText('Version one opening paragraph.')
      },
      force: true
    })

    const v1 = await getChapter(storagePath, series.id, book.id, summary.id)
    const checkpoint = await createChapterSnapshot(storagePath, v1, 'manual', {
      label: 'Before major rewrite'
    })
    expect(checkpoint?.reason).toBe('manual')

    // Identical auto snapshot is deduplicated
    const duplicateAuto = await createChapterSnapshot(storagePath, v1, 'auto', {
      minAutoIntervalMs: 0,
      minAutoWordDelta: 0
    })
    expect(duplicateAuto).toBeUndefined()

    // Edit chapter to V2
    await saveChapterWithConflictCheck(storagePath, {
      chapter: {
        ...v1,
        content: docWithText('Completely rewritten version two with more prose and detail.')
      },
      force: true
    })

    const v2 = await getChapter(storagePath, series.id, book.id, summary.id)
    expect(v2.wordCount).toBe(9)

    // Restore V1 checkpoint -> must create a pre-restore backup of V2 automatically
    const restored = await restoreChapterFromSnapshot(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: summary.id,
      snapshotId: checkpoint!.id
    })

    expect(restored.chapter.wordCount).toBe(4)
    expect(restored.preRestoreSnapshotId).toBeTruthy()

    const snapshots = await listChapterSnapshots(storagePath, summary.id)
    expect(snapshots.some((snap) => snap.id === restored.preRestoreSnapshotId && snap.reason === 'pre-restore')).toBe(
      true
    )

    // Restore back to V2 using the pre-restore backup
    const restoredBack = await restoreChapterFromSnapshot(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: summary.id,
      snapshotId: restored.preRestoreSnapshotId!
    })
    expect(restoredBack.chapter.wordCount).toBe(9)
  })

  it('rejects path traversal identifiers in storage path helpers', () => {
    expect(() => getChapterFilePath(storagePath, '../escape', 'book1', 'ch1')).toThrow()
    expect(() => getChapterFilePath(storagePath, 'series1', 'book1', '../../etc/passwd')).toThrow()
    expect(() =>
      getBibleEntryPath(storagePath, 'series', 'series1', undefined, '../bad', 'entry1')
    ).toThrow()
  })

  it('releases locks cleanly on rejection without unhandledRejection and avoids deadlock in reorderSeriesBooks', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      await expect(
        withFileLock(join(storagePath, 'lock-test.json'), async () => {
          throw new Error('simulated failure')
        })
      ).rejects.toThrow('simulated failure')

      // Lock must still be usable after a failure
      const next = await withFileLock(join(storagePath, 'lock-test.json'), async () => 'recovered')
      expect(next).toBe('recovered')

      // Allow microtask tick to confirm zero unhandled rejections
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 20))
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }

    // reorderSeriesBooks must not deadlock on nested series file lock
    const series = await createSeries(storagePath, { name: 'Reorder Saga' })
    const b1 = await createBook(storagePath, { seriesId: series.id, title: 'First' })
    const b2 = await createBook(storagePath, { seriesId: series.id, title: 'Second' })
    await reorderSeriesBooks(storagePath, series.id, [b2.id, b1.id])
    const reordered = await listBooks(storagePath, series.id)
    expect(reordered.map((book) => book.id)).toEqual([b2.id, b1.id])
  })

  it('tolerates stray OS files and Drive conflict folders inside series and bible directories', async () => {
    const series = await createSeries(storagePath, { name: 'Resilient Saga' })
    writeFileSync(join(storagePath, 'series', series.id, 'bible', 'desktop.ini'), 'ignored', 'utf-8')
    const conflictFolder = join(storagePath, 'series', series.id, 'bible', 'characters (1)')
    const straySeriesFolder = join(storagePath, 'series', 'My Series (1)')
    const { mkdirSync } = await import('node:fs')
    mkdirSync(conflictFolder, { recursive: true })
    mkdirSync(straySeriesFolder, { recursive: true })

    const seriesList = await listSeries(storagePath)
    expect(seriesList.map((item) => item.id)).toEqual([series.id])

    const bibleEntries = await listBibleEntries({
      storagePath,
      scope: 'series',
      seriesId: series.id
    })
    expect(bibleEntries).toEqual([])
  })

  it('evicts auto snapshots before manual checkpoints when total snapshot limit is reached', async () => {
    const series = await createSeries(storagePath, { name: 'Prune Test' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Ch 1'
    })
    const chapter = await getChapter(storagePath, series.id, book.id, summary.id)

    const manual = await createChapterSnapshot(
      storagePath,
      { ...chapter, content: docWithText('Important manual milestone.') },
      'manual',
      { label: 'Keep Me', maxAutoSnapshots: 5, maxTotalSnapshots: 3 }
    )

    for (let i = 1; i <= 4; i += 1) {
      await createChapterSnapshot(
        storagePath,
        { ...chapter, content: docWithText(`Auto draft number ${i}`) },
        'auto',
        { minAutoIntervalMs: 0, minAutoWordDelta: 0, maxAutoSnapshots: 5, maxTotalSnapshots: 3 }
      )
    }

    const remaining = await listChapterSnapshots(storagePath, summary.id)
    expect(remaining).toHaveLength(3)
    expect(remaining.some((snap) => snap.id === manual?.id)).toBe(true)
  })

  it('backs up unsaved in-memory edits into pre-restore snapshot when restoring an older version', async () => {
    const series = await createSeries(storagePath, { name: 'Unsaved Restore' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })
    const summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Ch 1'
    })
    const v1 = await getChapter(storagePath, series.id, book.id, summary.id)
    const checkpoint = await createChapterSnapshot(
      storagePath,
      { ...v1, content: docWithText('Saved checkpoint text.') },
      'manual',
      { label: 'Saved CP' }
    )

    const restored = await restoreChapterFromSnapshot(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: summary.id,
      snapshotId: checkpoint!.id,
      unsavedCurrentChapter: {
        ...v1,
        content: docWithText('Unsaved prose typed right before hitting restore.')
      }
    })

    expect(restored.preRestoreSnapshotId).toBeTruthy()
    const preRestoreSnap = await getChapterSnapshot(
      storagePath,
      summary.id,
      restored.preRestoreSnapshotId!
    )
    expect(preRestoreSnap.wordCount).toBe(7)
  })

  it('never renames or quarantines external files via readExternalJson', async () => {
    const gdocPath = join(storagePath, 'Chapter 1.gdoc')
    writeFileSync(gdocPath, '', 'utf-8')

    await expect(readExternalJson(gdocPath)).rejects.toThrow()
    expect(existsSync(gdocPath)).toBe(true)
    const backups = readdirSync(storagePath).filter((name) => name.includes('.corrupt.'))
    expect(backups).toEqual([])
  })
})
