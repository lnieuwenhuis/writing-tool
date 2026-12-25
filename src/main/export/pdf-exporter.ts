import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import type { PdfPageSize } from '@shared/types'
import { escapeXml, type ExportDocumentOptions } from './docx-exporter'
import { renderNodesToXhtml } from './epub-exporter'

export interface PdfExportOptions extends ExportDocumentOptions {
  pageSize?: PdfPageSize
}

export function buildManuscriptPrintHtml(options: PdfExportOptions): string {
  const includeTitlePage = options.includeTitlePage !== false
  const includeChapterNumbers = options.includeChapterNumbers === true
  const includeSceneDividers = options.includeSceneDividers !== false
  const subtitle =
    options.subtitle !== undefined ? options.subtitle.trim() : options.book.subtitle?.trim()
  const author = options.author?.trim()

  const sections: string[] = []

  if (includeTitlePage) {
    sections.push(`<section class="title-page">
  <h1 class="book-title">${escapeXml(options.book.title)}</h1>
  ${subtitle ? `<p class="book-subtitle">${escapeXml(subtitle)}</p>` : ''}
  ${author ? `<p class="book-author">By ${escapeXml(author)}</p>` : ''}
</section>`)
  }

  options.chapters.forEach((chapter, index) => {
    const heading = includeChapterNumbers ? `Chapter ${index + 1}: ${chapter.title}` : chapter.title
    const body = renderNodesToXhtml(chapter.content?.content ?? [], { includeSceneDividers })
    sections.push(`<section class="chapter">
  <h1 class="chapter-heading">${escapeXml(heading)}</h1>
  ${body}
</section>`)
  })

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(options.book.title)}</title>
    <style>
      @page {
        margin: 22mm 20mm;
      }
      body {
        font-family: Georgia, "Times New Roman", serif;
        font-size: 11.5pt;
        line-height: 1.7;
        color: #111827;
        margin: 0;
      }
      .title-page {
        min-height: 80vh;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        text-align: center;
        page-break-after: always;
      }
      .book-title {
        font-size: 28pt;
        margin: 0 0 12pt;
      }
      .book-subtitle {
        font-size: 14pt;
        font-style: italic;
        color: #4b5563;
        margin: 0 0 24pt;
      }
      .book-author {
        font-size: 13pt;
        margin-top: 24pt;
      }
      .chapter {
        page-break-before: always;
      }
      .chapter:first-child {
        page-break-before: auto;
      }
      .chapter-heading {
        font-size: 19pt;
        margin: 0 0 18pt;
        page-break-after: avoid;
      }
      h2 { font-size: 14pt; margin: 16pt 0 8pt; page-break-after: avoid; }
      h3 { font-size: 12pt; margin: 12pt 0 6pt; page-break-after: avoid; }
      p { margin: 0 0 10pt; orphans: 2; widows: 2; }
      blockquote {
        margin: 12pt 20pt;
        padding-left: 12pt;
        border-left: 3px solid #cbd5e1;
        font-style: italic;
        color: #374151;
      }
      ul, ol { margin: 8pt 0 12pt 20pt; }
      hr.scene-break {
        border: 0;
        text-align: center;
        margin: 18pt 0;
      }
      hr.scene-break::after {
        content: "* * *";
        letter-spacing: 0.4em;
        color: #4b5563;
      }
      table {
        border-collapse: collapse;
        margin: 14pt auto;
        page-break-inside: avoid;
      }
      td, th {
        border: 1px solid #374151;
        padding: 6pt 10pt;
      }
    </style>
  </head>
  <body>
    ${sections.join('\n')}
  </body>
</html>`
}

export async function buildPdfBuffer(options: PdfExportOptions): Promise<Buffer> {
  const html = buildManuscriptPrintHtml(options)
  const tempHtmlPath = join(tmpdir(), `writingtool-pdf-${process.pid}-${randomUUID()}.html`)
  await fs.writeFile(tempHtmlPath, html, { encoding: 'utf-8', mode: 0o600 })

  let renderWindow: BrowserWindow | undefined
  try {
    renderWindow = new BrowserWindow({
      show: false,
      width: 800,
      height: 1100,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false
      }
    })

    // Load from a temp file instead of a data: URL so full-length novels never hit Chromium's 2 MB URL cap.
    await renderWindow.loadFile(tempHtmlPath)
    const pdfBuffer = await renderWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: options.pageSize ?? 'A4',
      displayHeaderFooter: false
    })
    return Buffer.from(pdfBuffer)
  } finally {
    if (renderWindow && !renderWindow.isDestroyed()) {
      renderWindow.destroy()
    }
    await fs.unlink(tempHtmlPath).catch(() => undefined)
  }
}
