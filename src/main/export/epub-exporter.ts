import { createHash } from 'node:crypto'
import type { JSONContent } from '@tiptap/core'
import { escapeXml, type ExportDocumentOptions } from './docx-exporter'
import { createZipBuffer, type ZipEntryInput } from './zip-writer'

function toDeterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex').slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function buildEpubBuffer(options: ExportDocumentOptions): Buffer {
  const bookId = `urn:uuid:${toDeterministicUuid(`writingtool:${options.book.id}`)}`
  const title = options.book.title
  const subtitle =
    options.subtitle !== undefined ? options.subtitle.trim() : options.book.subtitle?.trim()
  const author = options.author?.trim() || 'Unknown Author'
  const includeTitlePage = options.includeTitlePage !== false || options.chapters.length === 0
  const includeChapterNumbers = options.includeChapterNumbers === true
  const includeSceneDividers = options.includeSceneDividers !== false
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

  const entries: ZipEntryInput[] = [
    // EPUB specification requires mimetype to be the first entry and stored uncompressed.
    {
      name: 'mimetype',
      data: 'application/epub+zip',
      compression: 'store'
    },
    {
      name: 'META-INF/container.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
    },
    {
      name: 'OEBPS/styles.css',
      data: `body {
  font-family: Georgia, "Times New Roman", serif;
  line-height: 1.65;
  margin: 1.5em;
  color: #1a1a1a;
}
h1, h2, h3 {
  font-family: Georgia, serif;
  line-height: 1.25;
  page-break-after: avoid;
}
h1 {
  font-size: 1.8em;
  margin-top: 1.5em;
  margin-bottom: 1em;
}
p {
  margin: 0 0 0.9em 0;
}
blockquote {
  margin: 1em 1.5em;
  padding-left: 1em;
  border-left: 3px solid #cccccc;
  font-style: italic;
}
hr.scene-break {
  border: 0;
  text-align: center;
  margin: 1.5em 0;
}
hr.scene-break::after {
  content: "* * *";
  letter-spacing: 0.4em;
}
.title-page {
  text-align: center;
  margin-top: 30%;
}
.title-page .subtitle {
  font-style: italic;
  margin-top: 0.5em;
}
.title-page .author {
  margin-top: 2em;
  font-size: 1.1em;
}
table {
  border-collapse: collapse;
  margin: 1.25em auto;
  width: auto;
}
td, th {
  border: 1px solid #333333;
  padding: 0.5em 0.8em;
}
`
    }
  ]

  const manifestItems: string[] = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="styles.css" media-type="text/css"/>'
  ]
  const spineItems: string[] = []
  const navLinks: Array<{ href: string; label: string }> = []

  if (includeTitlePage) {
    manifestItems.push('<item id="title-page" href="title.xhtml" media-type="application/xhtml+xml"/>')
    spineItems.push('<itemref idref="title-page"/>')
    navLinks.push({ href: 'title.xhtml', label: title })

    entries.push({
      name: 'OEBPS/title.xhtml',
      data: wrapXhtml(
        title,
        `<section class="title-page">
  <h1>${escapeXml(title)}</h1>
  ${subtitle ? `<p class="subtitle">${escapeXml(subtitle)}</p>` : ''}
  <p class="author">${escapeXml(author)}</p>
</section>`
      )
    })
  }

  options.chapters.forEach((chapter, index) => {
    const num = String(index + 1).padStart(3, '0')
    const id = `chapter-${num}`
    const href = `${id}.xhtml`
    const heading = includeChapterNumbers ? `Chapter ${index + 1}: ${chapter.title}` : chapter.title

    manifestItems.push(`<item id="${id}" href="${href}" media-type="application/xhtml+xml"/>`)
    spineItems.push(`<itemref idref="${id}"/>`)
    navLinks.push({ href, label: heading })

    const bodyHtml = renderNodesToXhtml(chapter.content?.content ?? [], { includeSceneDividers })
    entries.push({
      name: `OEBPS/${href}`,
      data: wrapXhtml(heading, `<section><h1>${escapeXml(heading)}</h1>${bodyHtml}</section>`)
    })
  })

  const navListItems = navLinks
    .map((item) => `        <li><a href="${escapeXml(item.href)}">${escapeXml(item.label)}</a></li>`)
    .join('\n')

  entries.push({
    name: 'OEBPS/nav.xhtml',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
  <head>
    <meta charset="utf-8"/>
    <title>Table of Contents</title>
    <link rel="stylesheet" type="text/css" href="styles.css"/>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>Contents</h1>
      <ol>
${navListItems}
      </ol>
    </nav>
  </body>
</html>`
  })

  const ncxPoints = navLinks
    .map(
      (item, idx) => `    <navPoint id="navPoint-${idx + 1}" playOrder="${idx + 1}">
      <navLabel><text>${escapeXml(item.label)}</text></navLabel>
      <content src="${escapeXml(item.href)}"/>
    </navPoint>`
    )
    .join('\n')

  entries.push({
    name: 'OEBPS/toc.ncx',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(bookId)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(title)}</text></docTitle>
  <navMap>
${ncxPoints}
  </navMap>
</ncx>`
  })

  entries.push({
    name: 'OEBPS/content.opf',
    data: `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(bookId)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${modifiedIso}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>`
  })

  return createZipBuffer(entries)
}

function wrapXhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
  <head>
    <meta charset="utf-8"/>
    <title>${escapeXml(title)}</title>
    <link rel="stylesheet" type="text/css" href="styles.css"/>
  </head>
  <body>
    ${body}
  </body>
</html>`
}

export function renderNodesToXhtml(
  nodes: JSONContent[],
  opts: { includeSceneDividers: boolean }
): string {
  const parts: string[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph': {
        const inner = renderInlineXhtml(node.content ?? [])
        parts.push(`<p>${inner || '&#160;'}</p>`)
        break
      }
      case 'heading': {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 2)))
        parts.push(`<h${level}>${renderInlineXhtml(node.content ?? [])}</h${level}>`)
        break
      }
      case 'blockquote': {
        parts.push(`<blockquote>${renderNodesToXhtml(node.content ?? [], opts)}</blockquote>`)
        break
      }
      case 'bulletList': {
        const items = (node.content ?? [])
          .map((item) => `<li>${renderNodesToXhtml(item.content ?? [], opts)}</li>`)
          .join('')
        parts.push(`<ul>${items}</ul>`)
        break
      }
      case 'orderedList': {
        const startAttr =
          typeof node.attrs?.start === 'number' &&
          Number.isFinite(node.attrs.start) &&
          node.attrs.start !== 1
            ? ` start="${node.attrs.start}"`
            : ''
        const items = (node.content ?? [])
          .map((item) => `<li>${renderNodesToXhtml(item.content ?? [], opts)}</li>`)
          .join('')
        parts.push(`<ol${startAttr}>${items}</ol>`)
        break
      }
      case 'codeBlock': {
        const codeText = (node.content ?? [])
          .map((child) => (child.type === 'text' && typeof child.text === 'string' ? child.text : ''))
          .join('')
        parts.push(`<pre><code>${escapeXml(codeText)}</code></pre>`)
        break
      }
      case 'sceneDivider': {
        if (opts.includeSceneDividers) {
          parts.push('<hr class="scene-break"/>')
        }
        break
      }
      case 'horizontalRule': {
        parts.push('<hr/>')
        break
      }
      case 'table': {
        const rows = (node.content ?? [])
          .map((row) => {
            const cells = (row.content ?? [])
              .map((cell) => {
                const tag = cell.type === 'tableHeader' ? 'th' : 'td'
                const attrs: string[] = []
                const colspan = Number(cell.attrs?.colspan ?? 1)
                const rowspan = Number(cell.attrs?.rowspan ?? 1)
                if (colspan > 1) {
                  attrs.push(`colspan="${colspan}"`)
                }
                if (rowspan > 1) {
                  attrs.push(`rowspan="${rowspan}"`)
                }
                const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
                return `<${tag}${attrStr}>${renderNodesToXhtml(cell.content ?? [], opts)}</${tag}>`
              })
              .join('')
            return `<tr>${cells}</tr>`
          })
          .join('')
        parts.push(`<table><tbody>${rows}</tbody></table>`)
        break
      }
      default: {
        if (node.content && node.content.length > 0) {
          parts.push(renderNodesToXhtml(node.content, opts))
        }
      }
    }
  }

  return parts.join('\n')
}

function renderInlineXhtml(nodes: JSONContent[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') {
        return '<br/>'
      }
      if (node.type !== 'text' || typeof node.text !== 'string') {
        return ''
      }

      let rendered = escapeXml(node.text)
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') {
          rendered = `<strong>${rendered}</strong>`
        } else if (mark.type === 'italic') {
          rendered = `<em>${rendered}</em>`
        } else if (mark.type === 'strike') {
          rendered = `<s>${rendered}</s>`
        } else if (mark.type === 'code') {
          rendered = `<code>${rendered}</code>`
        }
      }
      return rendered
    })
    .join('')
}
