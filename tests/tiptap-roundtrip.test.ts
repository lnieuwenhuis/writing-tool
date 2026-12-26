import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRichTextBaseExtensions } from '../src/shared/editor/rich-text-extensions'
import {
  htmlToTipTap,
  tipTapToGoogleDocsHtml,
  tipTapToHtml
} from '../src/main/google/docs-converter'
import { createBook } from '../src/main/storage/book-storage'
import { createChapter, getChapter, saveChapterWithConflictCheck } from '../src/main/storage/chapter-storage'
import { createSeries } from '../src/main/storage/series-storage'
import { exportBookToFile } from '../src/main/export/book-exporter'
import { calculateWordCount } from '../src/shared/utils'

function buildLegacyChapterDoc(index: number): JSONContent {
  const blocks: JSONContent[] = [
    {
      type: 'heading',
      attrs: { level: ((index % 3) + 1) as 1 | 2 | 3 },
      content: [{ type: 'text', text: `Act ${Math.floor(index / 5) + 1} — Chapter ${index + 1}` }]
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Plain text with ' },
        { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
        { type: 'text', text: ', ' },
        { type: 'text', text: 'italic', marks: [{ type: 'italic' }] },
        { type: 'text', text: ', ' },
        { type: 'text', text: 'strike', marks: [{ type: 'strike' }] },
        { type: 'text', text: ', and ' },
        { type: 'text', text: 'inline-code', marks: [{ type: 'code' }] },
        { type: 'text', text: ' plus https://example.com/unchanged and Rule one = two points.' }
      ]
    },
    {
      type: 'sceneDivider',
      attrs: {
        beatId: `beat-${index}`,
        label: '',
        summary: `Scene beat ${index + 1} summary`,
        status: index % 2 === 0 ? 'wip' : 'done',
        completed: index % 2 === 1
      }
    },
    {
      type: 'blockquote',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: `“Remember the lighthouse,” whispered watcher #${index + 1}.` }]
        }
      ]
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lantern oil' }] }]
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Signal flags' }] }]
        }
      ]
    },
    {
      type: 'orderedList',
      attrs: { start: 1 },
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First watch' }] }]
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second watch' }] }]
        }
      ]
    },
    {
      type: 'codeBlock',
      attrs: { language: null },
      content: [{ type: 'text', text: `SIGNAL_CODE_${index + 1}: READY` }]
    },
    {
      type: 'horizontalRule'
    },
    {
      type: 'table',
      attrs: {
        style: 'margin-left: auto; margin-right: auto; width: 360px;'
      },
      content: [
        {
          type: 'tableRow',
          attrs: { style: null },
          content: [
            {
              type: 'tableCell',
              attrs: {
                colspan: 1,
                rowspan: 1,
                colwidth: null,
                style:
                  'background-color: rgb(217, 251, 255); text-align: center; border: 1px solid rgb(0, 0, 0); font-weight: 700; width: 360px;'
              },
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: `System Notification #${index + 1}`,
                      marks: [{ type: 'bold' }]
                    }
                  ]
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Skill gained: Harbor Watch (Rank II)',
                      marks: [{ type: 'bold' }]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ]

  // Deliberately end half the chapters directly on a table or sceneDivider (no trailing paragraph)
  // to verify TipTap v3 does not inject synthetic trailing nodes into legacy saved chapters.
  if (index % 3 === 1) {
    blocks.push({
      type: 'sceneDivider',
      attrs: {
        beatId: `tail-beat-${index}`,
        label: '',
        summary: 'Trailing beat',
        status: 'todo',
        completed: false
      }
    })
  } else if (index % 3 === 2) {
    blocks.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Line one before break' },
        { type: 'hardBreak' },
        { type: 'text', text: 'Line two after break.' }
      ]
    })
  }

  return { type: 'doc', content: blocks }
}

describe('TipTap v3 legacy chapter round-trip compatibility', () => {
  let rootDir: string
  let storagePath: string

  beforeEach(async () => {
    rootDir = await fs.mkdtemp(join(tmpdir(), 'wt-tiptap-v3-'))
    storagePath = join(rootDir, 'WritingTool')
    await fs.mkdir(storagePath, { recursive: true })
  })

  afterEach(async () => {
    await fs.rm(rootDir, { recursive: true, force: true })
  })

  it('round-trips a 25-chapter old-format book unchanged through ProseMirror schema, disk storage, HTML, and exports', async () => {
    const schema = getSchema(createRichTextBaseExtensions())
    const series = await createSeries(storagePath, { name: 'Legacy Chronology' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Large Legacy Novel' })

    const originalDocs: JSONContent[] = []

    for (let i = 0; i < 25; i += 1) {
      const legacyDoc = buildLegacyChapterDoc(i)
      originalDocs.push(legacyDoc)

      // 1. Direct TipTap v3 schema round-trip MUST equal original old-format JSON byte-for-byte
      const parsed = schema.nodeFromJSON(legacyDoc).toJSON() as JSONContent
      expect(parsed).toEqual(legacyDoc)

      // 2. Disk save + reload round-trip MUST preserve exact JSON content
      const created = await createChapter(storagePath, {
        seriesId: series.id,
        bookId: book.id,
        title: `Chapter ${i + 1}`
      })
      const loaded = await getChapter(storagePath, series.id, book.id, created.id)
      const saveOutcome = await saveChapterWithConflictCheck(storagePath, {
        chapter: {
          ...loaded,
          content: parsed,
          wordCount: calculateWordCount(parsed)
        },
        expectedRevision: loaded.revision,
        expectedUpdatedAt: loaded.updatedAt,
        expectedContentHash: loaded.contentHash
      })
      expect(saveOutcome.saveResult.ok).toBe(true)

      const reloaded = await getChapter(storagePath, series.id, book.id, created.id)
      expect(reloaded.content).toEqual(legacyDoc)
    }

    // 3. HTML <-> TipTap server conversion preserves System Box styles and prose without linkification
    const sampleDoc = originalDocs[0]
    const html = tipTapToHtml(sampleDoc)
    expect(html).toContain('System Notification #1')
    expect(html).toContain('background-color: rgb(217, 251, 255)')
    expect(html).not.toContain('<a ')
    const reparsed = htmlToTipTap(html)
    expect(calculateWordCount(reparsed)).toBe(calculateWordCount(sampleDoc))

    const gdocsHtml = tipTapToGoogleDocsHtml(sampleDoc)
    expect(gdocsHtml).toContain('bgcolor="#D9FBFF"')
    expect(gdocsHtml).not.toContain('data-type="scene-divider"')

    // 4. Book exports (DOCX and EPUB) succeed cleanly across all 25 chapters
    const docxPath = join(rootDir, 'legacy-25.docx')
    const epubPath = join(rootDir, 'legacy-25.epub')
    const docxResult = await exportBookToFile(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      format: 'docx',
      outputPath: docxPath
    })
    const epubResult = await exportBookToFile(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      format: 'epub',
      outputPath: epubPath
    })
    expect(docxResult.chapterCount).toBe(25)
    expect(epubResult.chapterCount).toBe(25)
  })
})
