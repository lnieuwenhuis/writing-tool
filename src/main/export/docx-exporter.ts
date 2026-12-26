import type { JSONContent } from '@tiptap/core'
import type { Book, Chapter } from '@shared/types'
import { createZipBuffer } from './zip-writer'

export interface ExportDocumentOptions {
  book: Book
  chapters: Chapter[]
  author?: string
  subtitle?: string
  includeTitlePage?: boolean
  includeChapterNumbers?: boolean
  includeSceneDividers?: boolean
}

export function buildDocxBuffer(options: ExportDocumentOptions): Buffer {
  const bodyXml = buildDocumentBodyXml(options)
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>
        <w:sz w:val="24"/>
        <w:szCs w:val="24"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="160" w:line="320" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="2400" w:after="240"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:after="480"/></w:pPr>
    <w:rPr><w:i/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="480" w:after="240"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:spacing w:before="360" w:after="180"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:pPr><w:spacing w:before="240" w:after="120"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:pPr><w:ind w:left="720" w:right="720"/><w:spacing w:after="160"/></w:pPr>
    <w:rPr><w:i/></w:rPr>
  </w:style>
</w:styles>`

  return createZipBuffer([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'word/_rels/document.xml.rels', data: docRelsXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/document.xml', data: documentXml }
  ])
}

function buildDocumentBodyXml(options: ExportDocumentOptions): string {
  const parts: string[] = []
  const includeTitlePage = options.includeTitlePage !== false
  const includeChapterNumbers = options.includeChapterNumbers === true
  const includeSceneDividers = options.includeSceneDividers !== false

  if (includeTitlePage) {
    parts.push(
      `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>${escapeXml(options.book.title)}</w:t></w:r></w:p>`
    )
    const subtitle =
      options.subtitle !== undefined ? options.subtitle.trim() : options.book.subtitle?.trim()
    if (subtitle) {
      parts.push(
        `<w:p><w:pPr><w:pStyle w:val="Subtitle"/></w:pPr><w:r><w:t>${escapeXml(subtitle)}</w:t></w:r></w:p>`
      )
    }
    if (options.author?.trim()) {
      parts.push(
        `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="720"/></w:pPr><w:r><w:t>${escapeXml(`By ${options.author.trim()}`)}</w:t></w:r></w:p>`
      )
    }
    if (options.chapters.length > 0) {
      parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    }
  }

  options.chapters.forEach((chapter, index) => {
    if (index > 0) {
      parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    }

    const headingTitle = includeChapterNumbers
      ? `Chapter ${index + 1}: ${chapter.title}`
      : chapter.title

    parts.push(
      `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${escapeXml(headingTitle)}</w:t></w:r></w:p>`
    )

    const blocks = renderNodesToDocx(chapter.content?.content ?? [], { includeSceneDividers })
    parts.push(...blocks)
  })

  if (parts.length === 0) {
    parts.push('<w:p/>')
  }

  return parts.join('\n')
}

function renderNodesToDocx(
  nodes: JSONContent[],
  opts: { includeSceneDividers: boolean; listPrefix?: string; quote?: boolean }
): string[] {
  const out: string[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph': {
        const runs = renderInlineRuns(node.content ?? [], opts.listPrefix)
        const style = opts.quote ? '<w:pPr><w:pStyle w:val="Quote"/></w:pPr>' : ''
        out.push(`<w:p>${style}${runs}</w:p>`)
        break
      }
      case 'heading': {
        const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 2)))
        const runs = renderInlineRuns(node.content ?? [])
        out.push(`<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>${runs}</w:p>`)
        break
      }
      case 'blockquote': {
        out.push(
          ...renderNodesToDocx(node.content ?? [], {
            ...opts,
            quote: true
          })
        )
        break
      }
      case 'bulletList': {
        for (const item of node.content ?? []) {
          const itemChildren = item.content ?? []
          itemChildren.forEach((child, childIdx) => {
            out.push(
              ...renderNodesToDocx([child], {
                ...opts,
                listPrefix: childIdx === 0 ? '• ' : undefined
              })
            )
          })
        }
        break
      }
      case 'orderedList': {
        const startNum =
          typeof node.attrs?.start === 'number' && Number.isFinite(node.attrs.start)
            ? node.attrs.start
            : 1
        ;(node.content ?? []).forEach((item, idx) => {
          const itemChildren = item.content ?? []
          itemChildren.forEach((child, childIdx) => {
            out.push(
              ...renderNodesToDocx([child], {
                ...opts,
                listPrefix: childIdx === 0 ? `${startNum + idx}. ` : undefined
              })
            )
          })
        })
        break
      }
      case 'codeBlock': {
        const codeText = (node.content ?? [])
          .map((child) => (child.type === 'text' && typeof child.text === 'string' ? child.text : ''))
          .join('')
        const lines = codeText.split('\n')
        const runs = lines
          .map((line, lineIdx) => {
            const br = lineIdx > 0 ? '<w:br/>' : ''
            return `<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/></w:rPr>${br}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`
          })
          .join('')
        out.push(`<w:p><w:pPr><w:ind w:left="360"/></w:pPr>${runs}</w:p>`)
        break
      }
      case 'sceneDivider': {
        if (opts.includeSceneDividers) {
          out.push(
            '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/></w:pPr><w:r><w:t>* * *</w:t></w:r></w:p>'
          )
        }
        break
      }
      case 'horizontalRule': {
        out.push(
          '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="200" w:after="200"/></w:pPr><w:r><w:t>---</w:t></w:r></w:p>'
        )
        break
      }
      case 'table': {
        out.push(renderTableToDocx(node, opts))
        break
      }
      default: {
        if (node.content && node.content.length > 0) {
          out.push(...renderNodesToDocx(node.content, opts))
        }
      }
    }
  }

  return out
}

function renderTableToDocx(
  tableNode: JSONContent,
  opts: { includeSceneDividers: boolean }
): string {
  const rowsXml = (tableNode.content ?? [])
    .map((rowNode) => {
      const cellsXml = (rowNode.content ?? [])
        .map((cellNode) => {
          const inner = renderNodesToDocx(cellNode.content ?? [], opts)
          const cellBody = inner.length > 0 ? inner.join('') : '<w:p/>'
          const fillHex = extractHexFill(
            typeof cellNode.attrs?.style === 'string' ? cellNode.attrs.style : undefined
          )
          const colspan = Number(cellNode.attrs?.colspan ?? 1)
          const gridSpan = colspan > 1 ? `<w:gridSpan w:val="${colspan}"/>` : ''
          const shading = fillHex
            ? `<w:shd w:val="clear" w:color="auto" w:fill="${fillHex}"/>`
            : ''
          return `<w:tc><w:tcPr>${gridSpan}${shading}</w:tcPr>${cellBody}</w:tc>`
        })
        .join('')
      return `<w:tr>${cellsXml}</w:tr>`
    })
    .join('')

  return `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="6" w:space="0" w:color="333333"/><w:left w:val="single" w:sz="6" w:space="0" w:color="333333"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="333333"/><w:right w:val="single" w:sz="6" w:space="0" w:color="333333"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="666666"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="666666"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`
}

function renderInlineRuns(nodes: JSONContent[], prefix?: string): string {
  const runs: string[] = []
  if (prefix) {
    runs.push(`<w:r><w:t xml:space="preserve">${escapeXml(prefix)}</w:t></w:r>`)
  }

  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      runs.push('<w:r><w:br/></w:r>')
      continue
    }

    if (node.type === 'text' && typeof node.text === 'string') {
      const marks = node.marks ?? []
      const rPrParts: string[] = []
      if (marks.some((mark) => mark.type === 'bold')) {
        rPrParts.push('<w:b/>')
      }
      if (marks.some((mark) => mark.type === 'italic')) {
        rPrParts.push('<w:i/>')
      }
      if (marks.some((mark) => mark.type === 'strike')) {
        rPrParts.push('<w:strike/>')
      }
      if (marks.some((mark) => mark.type === 'code')) {
        rPrParts.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>')
      }
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : ''
      runs.push(`<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(node.text)}</w:t></w:r>`)
    }
  }

  return runs.join('')
}

function extractHexFill(style: string | undefined): string | undefined {
  if (!style) {
    return undefined
  }
  const match = style.match(/background-color\s*:\s*([^;]+)/i)
  if (!match) {
    return undefined
  }
  const value = match[1].trim()
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    return hex[1].toUpperCase()
  }
  const shortHex = value.match(/^#([0-9a-f]{3})$/i)
  if (shortHex) {
    return shortHex[1]
      .split('')
      .map((ch) => `${ch}${ch}`)
      .join('')
      .toUpperCase()
  }
  const rgb = value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (rgb) {
    return rgb
      .slice(1)
      .map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  }
  return undefined
}

export function escapeXml(value: string): string {
  // Strip XML 1.0 illegal control characters while preserving tab, LF, CR.
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
