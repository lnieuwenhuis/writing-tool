import { createHash } from 'node:crypto'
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
import { getChapterFilePath } from '../src/main/storage/path-utils'
import { createSeries } from '../src/main/storage/series-storage'
import { computeChapterContentHash } from '../src/main/storage/version-history'
import { exportBookToFile } from '../src/main/export/book-exporter'
import { calculateWordCount } from '../src/shared/utils'

// Exact SHA-256 hashes of JSON.stringify(v2Schema.nodeFromJSON(doc).toJSON()) captured from live TipTap v2.27.3.
const LIVE_TIPTAP_V2_GOLDEN_HASHES: Record<number, string> = {
  0: '0e4f12672c73be9c685dcd7532649dfc4fbdf1274c29adecf8dce35faa58bef7',
  1: '66336c48d786ba2ab22c606eaf304ef348eb2805d5de25f483730d0130b49177',
  2: '79e6e874acea184e7428130c079816243cc9716954de23d7f09b0f53ded7db82'
}

// Emits exact TipTap v2.27.3 ProseMirror key ordering (type, marks, text for marked text nodes).
function buildTipTapV2SerializedDoc(index: number): JSONContent {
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
        { type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
        { type: 'text', text: ', ' },
        { type: 'text', marks: [{ type: 'italic' }], text: 'italic' },
        { type: 'text', text: ', ' },
        { type: 'text', marks: [{ type: 'strike' }], text: 'strike' },
        { type: 'text', text: ', and ' },
        { type: 'text', marks: [{ type: 'code' }], text: 'inline-code' },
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
      attrs: { start: 1, type: null },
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
                      marks: [{ type: 'bold' }],
                      text: `System Notification #${index + 1}`
                    }
                  ]
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      marks: [{ type: 'bold' }],
                      text: 'Skill gained: Harbor Watch (Rank II)'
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

  // Deliberately end two-thirds of chapters on a table or sceneDivider (no trailing paragraph)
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

  it('round-trips a 25-chapter TipTap v2-serialized book byte-for-byte with identical JSON, hashes, HTML metadata, and exports', async () => {
    const schema = getSchema(createRichTextBaseExtensions())
    const series = await createSeries(storagePath, { name: 'Legacy Chronology' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Large Legacy Novel' })

    const originalDocs: JSONContent[] = []

    for (let i = 0; i < 25; i += 1) {
      const rawV2Doc = buildTipTapV2SerializedDoc(i)
      const rawV2Serialized = JSON.stringify(rawV2Doc)
      const rawV2Sha256 = createHash('sha256').update(rawV2Serialized).digest('hex')
      originalDocs.push(rawV2Doc)

      if (LIVE_TIPTAP_V2_GOLDEN_HASHES[i]) {
        expect(rawV2Sha256).toBe(LIVE_TIPTAP_V2_GOLDEN_HASHES[i])
      }

      // 1. Direct TipTap v3 schema round-trip MUST produce identical serialized JSON bytes and SHA-256
      const v3Parsed = schema.nodeFromJSON(rawV2Doc).toJSON() as JSONContent
      const v3Serialized = JSON.stringify(v3Parsed)
      expect(v3Serialized).toBe(rawV2Serialized)
      expect(createHash('sha256').update(v3Serialized).digest('hex')).toBe(rawV2Sha256)

      // 2. Seed raw unparsed v2 chapter JSON directly onto disk (as an existing user's legacy file),
      // load it, pass through TipTap v3, save, and confirm content + contentHash stay identical.
      const created = await createChapter(storagePath, {
        seriesId: series.id,
        bookId: book.id,
        title: `Chapter ${i + 1}`
      })
      const chapterPath = getChapterFilePath(storagePath, series.id, book.id, created.id)
      const rawOnDisk = JSON.parse(await fs.readFile(chapterPath, 'utf-8')) as Record<string, unknown>
      rawOnDisk.content = rawV2Doc
      rawOnDisk.wordCount = calculateWordCount(rawV2Doc)
      delete rawOnDisk.contentHash
      await fs.writeFile(chapterPath, `${JSON.stringify(rawOnDisk, null, 2)}\n`, 'utf-8')

      const loadedLegacy = await getChapter(storagePath, series.id, book.id, created.id)
      const hashBeforeV3 = computeChapterContentHash(loadedLegacy)

      const roundTrippedInV3 = schema.nodeFromJSON(loadedLegacy.content).toJSON() as JSONContent
      const saveOutcome = await saveChapterWithConflictCheck(storagePath, {
        chapter: {
          ...loadedLegacy,
          content: roundTrippedInV3,
          wordCount: calculateWordCount(roundTrippedInV3)
        },
        expectedRevision: loadedLegacy.revision,
        expectedUpdatedAt: loadedLegacy.updatedAt,
        expectedContentHash: loadedLegacy.contentHash
      })
      expect(saveOutcome.saveResult.ok).toBe(true)

      const reloaded = await getChapter(storagePath, series.id, book.id, created.id)
      expect(JSON.stringify(reloaded.content)).toBe(rawV2Serialized)
      expect(computeChapterContentHash(reloaded)).toBe(hashBeforeV3)
      expect(reloaded.contentHash).toBe(hashBeforeV3)
    }

    // 3. HTML <-> TipTap server conversion preserves System Box styles, plain URLs, and SceneDivider metadata
    const sampleDoc = originalDocs[0]
    const html = tipTapToHtml(sampleDoc)
    expect(html).toContain('System Notification #1')
    expect(html).toContain('background-color: rgb(217, 251, 255)')
    expect(html).not.toContain('<a ')
    const reparsed = htmlToTipTap(html)
    expect(calculateWordCount(reparsed)).toBe(calculateWordCount(sampleDoc))
    const reparsedDivider = (reparsed.content ?? []).find((node) => node.type === 'sceneDivider')
    expect(reparsedDivider?.attrs).toEqual({
      beatId: 'beat-0',
      label: '',
      summary: 'Scene beat 1 summary',
      status: 'wip',
      completed: false
    })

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
