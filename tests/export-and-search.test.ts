import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_DOC } from '@shared/types'
import { createSeries } from '@main/storage/series-storage'
import { createBook, getBook, updateBook } from '@main/storage/book-storage'
import {
  createChapter,
  deleteChapter,
  getChapter,
  listChapters,
  reorderChapters,
  saveChapterWithConflictCheck,
  updateChapter
} from '@main/storage/chapter-storage'
import { saveBibleEntry } from '@main/storage/bible-storage'
import { listChapterSnapshots } from '@main/storage/version-history'
import { replaceInBookChapters, searchBookWorkspace } from '@main/storage/book-search'
import { buildDocxBuffer } from '@main/export/docx-exporter'
import { buildEpubBuffer } from '@main/export/epub-exporter'
import { buildManuscriptPrintHtml } from '@main/export/pdf-exporter'

interface ParsedZipEntry {
  name: string
  compressionMethod: number
  data: Buffer
}

function parseZipEntries(buffer: Buffer): ParsedZipEntry[] {
  const entries: ParsedZipEntry[] = []
  let offset = 0

  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const compressionMethod = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf-8')
    const dataStart = nameStart + nameLength + extraLength
    const rawSlice = buffer.subarray(dataStart, dataStart + compressedSize)
    const data = compressionMethod === 8 ? inflateRawSync(rawSlice) : rawSlice

    entries.push({ name, compressionMethod, data })
    offset = dataStart + compressedSize
  }

  return entries
}

function richChapterDoc(text: string): typeof EMPTY_DOC {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: `${text} ` },
          { type: 'text', text: 'bold & bright', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'italic <note>', marks: [{ type: 'italic' }] }
        ]
      },
      {
        type: 'sceneDivider',
        attrs: { beatId: 'b1', summary: 'Scene transition', status: 'done' }
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Clue one' }] }]
          }
        ]
      },
      {
        type: 'codeBlock',
        content: [{ type: 'text', text: 'STATUS: HP 100/100\nMP 50/50' }]
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                attrs: { style: 'background-color: rgb(217, 251, 255);' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Level Up!' }] }]
              }
            ]
          }
        ]
      }
    ]
  }
}

describe('book export (DOCX, EPUB, PDF HTML) and book search/replace', () => {
  let storagePath: string

  beforeEach(() => {
    storagePath = mkdtempSync(join(tmpdir(), 'wt-export-search-'))
  })

  afterEach(() => {
    rmSync(storagePath, { recursive: true, force: true })
  })

  it('builds a valid DOCX archive with escaped XML, formatting, scene breaks, and tables', async () => {
    const series = await createSeries(storagePath, { name: 'Sea Saga' })
    const book = await createBook(storagePath, {
      seriesId: series.id,
      title: 'Storm & Harbor',
      subtitle: 'Book One'
    })
    const ch1Summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Dawn Watch'
    })
    const ch1 = await getChapter(storagePath, series.id, book.id, ch1Summary.id)
    await updateChapter(storagePath, { ...ch1, content: richChapterDoc('Captain Vane watched') })

    const chapters = await listChapters(storagePath, series.id, book.id)
    const docx = buildDocxBuffer({
      book,
      chapters,
      author: 'A. Writer',
      includeTitlePage: true,
      includeChapterNumbers: true,
      includeSceneDividers: true
    })

    expect(docx.subarray(0, 4).toString('binary')).toBe('PK\x03\x04')
    const entries = parseZipEntries(docx)
    const entryMap = new Map(entries.map((entry) => [entry.name, entry.data.toString('utf-8')]))

    expect(entryMap.has('[Content_Types].xml')).toBe(true)
    expect(entryMap.has('word/document.xml')).toBe(true)
    const docXml = entryMap.get('word/document.xml')!
    expect(docXml).toContain('Storm &amp; Harbor')
    expect(docXml).toContain('By A. Writer')
    expect(docXml).toContain('Chapter 1: Dawn Watch')
    expect(docXml).toContain('<w:b/>')
    expect(docXml).toContain('<w:i/>')
    expect(docXml).toContain('italic &lt;note&gt;')
    expect(docXml).toContain('* * *')
    expect(docXml).toContain('STATUS: HP 100/100')
    expect(docXml).toContain('w:fill="D9FBFF"')
    expect(docXml).toContain('Level Up!')
    // Verify End-Of-Central-Directory signature is present at end of ZIP
    expect(docx.readUInt32LE(docx.length - 22)).toBe(0x06054b50)
  })

  it('builds a valid EPUB 3 archive with uncompressed mimetype first and chapter XHTMLs', async () => {
    const series = await createSeries(storagePath, { name: 'Sea Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Tides of Ash' })
    const ch1Summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Prologue'
    })
    const ch1 = await getChapter(storagePath, series.id, book.id, ch1Summary.id)
    await updateChapter(storagePath, { ...ch1, content: richChapterDoc('Lanterns flickered') })

    const chapters = await listChapters(storagePath, series.id, book.id)
    const epub = buildEpubBuffer({
      book,
      chapters,
      author: 'A. Writer',
      includeTitlePage: true,
      includeSceneDividers: true
    })

    const entries = parseZipEntries(epub)
    expect(entries[0].name).toBe('mimetype')
    expect(entries[0].compressionMethod).toBe(0) // Must be uncompressed per EPUB spec
    expect(entries[0].data.toString('utf-8')).toBe('application/epub+zip')

    const entryMap = new Map(entries.map((entry) => [entry.name, entry.data.toString('utf-8')]))
    expect(entryMap.has('META-INF/container.xml')).toBe(true)
    expect(entryMap.has('OEBPS/content.opf')).toBe(true)
    expect(entryMap.has('OEBPS/nav.xhtml')).toBe(true)
    expect(entryMap.has('OEBPS/toc.ncx')).toBe(true)
    expect(entryMap.get('OEBPS/chapter-001.xhtml')).toContain('<strong>bold &amp; bright</strong>')
    expect(entryMap.get('OEBPS/chapter-001.xhtml')).toContain('<pre><code>STATUS: HP 100/100')
    expect(entryMap.get('OEBPS/chapter-001.xhtml')).toContain('<hr class="scene-break"/>')

    // Print HTML for PDF export should also include escaped markup and chapters
    const printHtml = buildManuscriptPrintHtml({ book, chapters, author: 'A. Writer' })
    expect(printHtml).toContain('Tides of Ash')
    expect(printHtml).toContain('Lanterns flickered')
    expect(printHtml).toContain('STATUS: HP 100/100')
    expect(printHtml).toContain('italic &lt;note&gt;')
  })

  it('searches across chapters and Story Bible and safely replaces with pre-replace snapshots', async () => {
    const series = await createSeries(storagePath, { name: 'Search Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book Search' })
    const c1s = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter One'
    })
    const c2s = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter Two'
    })
    const c1 = await getChapter(storagePath, series.id, book.id, c1s.id)
    const c2 = await getChapter(storagePath, series.id, book.id, c2s.id)

    await updateChapter(storagePath, {
      ...c1,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Captain Vane sailed past the harbor.' }]
          }
        ]
      }
    })
    await updateChapter(storagePath, {
      ...c2,
      notes: 'Remember Vane carries a silver compass.',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Vane met the council at midnight. vane-like wind.' }]
          }
        ]
      }
    })
    await saveBibleEntry(storagePath, {
      id: '',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'characters',
      name: 'Captain Vane',
      tags: ['navigator'],
      fields: [{ id: 'f1', label: 'Bio', type: 'text', value: 'Former harbor master.' }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    })

    const searchRes = await searchBookWorkspace(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'Vane',
      wholeWord: true,
      caseSensitive: true,
      includeBible: true
    })

    expect(searchRes.chapterHits).toHaveLength(2)
    expect(searchRes.bibleHits).toHaveLength(1)
    // Whole-word case-sensitive ignores 'vane-like' lowercase match
    expect(searchRes.totalMatches).toBe(4)

    const replaceRes = await replaceInBookChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'Vane',
      replacement: 'Kael',
      caseSensitive: true,
      wholeWord: true
    })
    expect(replaceRes.chaptersModified).toBe(2)
    expect(replaceRes.replacementsMade).toBe(2)

    const updatedC1 = await getChapter(storagePath, series.id, book.id, c1s.id)
    expect(JSON.stringify(updatedC1.content)).toContain('Captain Kael')

    // Pre-replace safety snapshot must exist
    const snaps = await listChapterSnapshots(storagePath, c1s.id)
    expect(snaps.some((s) => s.label?.includes('Before replace'))).toBe(true)
  })

  it('reorders chapters and backs up chapter to version history before deletion', async () => {
    const series = await createSeries(storagePath, { name: 'Order Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book Order' })
    const c1 = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'One'
    })
    const c2 = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Two'
    })

    const reordered = await reorderChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterOrder: [c2.id, c1.id]
    })
    expect(reordered.map((ch) => ch.id)).toEqual([c2.id, c1.id])

    await deleteChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      chapterId: c1.id
    })

    const remaining = await listChapters(storagePath, series.id, book.id)
    expect(remaining.map((ch) => ch.id)).toEqual([c2.id])

    // Safety snapshot created before delete
    const deletedBackups = await listChapterSnapshots(storagePath, c1.id)
    expect(deletedBackups.some((s) => s.label?.includes('Backup before deleting'))).toBe(true)
  })

  it('finds and replaces phrases spanning inline formatting marks without corrupting marks', async () => {
    const series = await createSeries(storagePath, { name: 'Cross-Mark Saga' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Formatted Book' })
    const c1s = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Ch 1'
    })
    const c1 = await getChapter(storagePath, series.id, book.id, c1s.id)
    await updateChapter(storagePath, {
      ...c1,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Captain ' },
              { type: 'text', text: 'Vane', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' visited café.' }
            ]
          }
        ]
      }
    })

    const search = await searchBookWorkspace(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'Captain Vane'
    })
    expect(search.chapterHits).toHaveLength(1)
    expect(search.totalMatches).toBe(1)

    const unicodeSearch = await searchBookWorkspace(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'café',
      wholeWord: true
    })
    expect(unicodeSearch.totalMatches).toBe(1)

    const replaced = await replaceInBookChapters(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      query: 'Captain Vane',
      replacement: 'Admiral Kael'
    })
    expect(replaced.replacementsMade).toBe(1)

    const after = await getChapter(storagePath, series.id, book.id, c1s.id)
    expect(JSON.stringify(after.content)).toContain('Admiral Kael')
    expect(JSON.stringify(after.content)).not.toContain('Vane')
  })

  it('preserves reordered chapterOrder when updating book metadata and blocks resurrecting deleted chapters', async () => {
    const series = await createSeries(storagePath, { name: 'Order Guard Saga' })
    const initialBook = await createBook(storagePath, { seriesId: series.id, title: 'Book' })
    const c1 = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: initialBook.id,
      title: 'One'
    })
    const c2 = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: initialBook.id,
      title: 'Two'
    })
    const staleBook = await getBook(storagePath, series.id, initialBook.id)

    await reorderChapters(storagePath, {
      seriesId: series.id,
      bookId: initialBook.id,
      chapterOrder: [c2.id, c1.id]
    })

    // Saving metadata with a stale book copy must not revert chapterOrder on disk
    const updatedBook = await updateBook(storagePath, {
      ...staleBook,
      wordCountGoal: 75000
    })
    expect(updatedBook.wordCountGoal).toBe(75000)
    expect(updatedBook.chapterOrder).toEqual([c2.id, c1.id])

    // Deleting a chapter snapshots unsaved edits and prevents stale non-forced saves from resurrecting it
    const loadedC1 = await getChapter(storagePath, series.id, initialBook.id, c1.id)
    await deleteChapter(storagePath, {
      seriesId: series.id,
      bookId: initialBook.id,
      chapterId: c1.id,
      unsavedCurrentChapter: {
        ...loadedC1,
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Unsaved final words.' }] }]
        }
      }
    })

    const snaps = await listChapterSnapshots(storagePath, c1.id)
    expect(snaps[0]?.wordCount).toBe(3)

    await expect(
      saveChapterWithConflictCheck(storagePath, {
        chapter: loadedC1,
        expectedRevision: loadedC1.revision,
        expectedUpdatedAt: loadedC1.updatedAt
      })
    ).rejects.toThrow(/deleted/)
  })
})
