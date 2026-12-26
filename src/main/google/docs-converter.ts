import { generateHTML, generateJSON } from '@tiptap/html/server'
import type { JSONContent } from '@tiptap/core'
import { createRichTextBaseExtensions } from '@shared/editor/rich-text-extensions'

export function sanitizeIncomingHtml(html: string): string {
  const withoutDangerousElements = html
    .replace(
      /<\s*(script|iframe|object|embed|applet|noscript|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      ''
    )
    .replace(/<\s*(script|iframe|object|embed|applet|meta|link|base)\b[^>]*\/?>/gi, '')

  // Sanitize attributes strictly inside HTML opening tags so ordinary prose (e.g. "Rule one = two") is never touched.
  return withoutDangerousElements.replace(
    /<([a-z][a-z0-9:-]*)(\s[^>]*)>/gi,
    (_fullMatch, tagName: string, rawAttrs: string) => {
      const cleanedAttrs = rawAttrs
        .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+)/gi, '')
        .replace(
          /\s+(href|src|action|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[\s\S]*?\2/gi,
          ''
        )
        .replace(
          /\s+(href|src|action|xlink:href)\s*=\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^\s/>]*/gi,
          ''
        )
      return `<${tagName}${cleanedAttrs}>`
    }
  )
}

export function htmlToTipTap(html: string): JSONContent {
  const sanitized = sanitizeIncomingHtml(html)
  return generateJSON(inlineSimpleClassStyles(sanitized), createRichTextBaseExtensions())
}

export function tipTapToHtml(content: JSONContent): string {
  return generateHTML(content, createRichTextBaseExtensions())
}

export function tipTapToGoogleDocsHtml(content: JSONContent): string {
  return toGoogleDocsFriendlyHtml(stripSceneDividerMarkersForExport(tipTapToHtml(content)))
}

function inlineSimpleClassStyles(html: string): string {
  const classStyles = new Map<string, string[]>()
  const htmlWithoutStyleBlocks = html.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_match, css) => {
    extractClassStyles(css).forEach((styles, className) => classStyles.set(className, styles))
    return ''
  })

  if (classStyles.size === 0) {
    return htmlWithoutStyleBlocks
  }

  return htmlWithoutStyleBlocks.replace(/<([a-z0-9:-]+)([^>]*)>/gi, (match, tagName, rawAttributes) => {
    const classMatch = rawAttributes.match(/\sclass=(["'])(.*?)\1/i)
    if (!classMatch) {
      return match
    }

    const classNames = classMatch[2].split(/\s+/).filter(Boolean)
    const inlineStyles = classNames.flatMap((className) => classStyles.get(className) ?? [])
    if (inlineStyles.length === 0) {
      return match
    }

    const styleMatch = rawAttributes.match(/\sstyle=(["'])(.*?)\1/i)
    const mergedStyle = normalizeStyle([
      ...inlineStyles,
      styleMatch?.[2] ?? ''
    ])

    const nextAttributes = styleMatch ? rawAttributes.replace(styleMatch[0], '') : rawAttributes

    return `<${tagName}${nextAttributes} style="${escapeHtmlAttribute(mergedStyle)}">`
  })
}

function extractClassStyles(css: string): Map<string, string[]> {
  const classStyles = new Map<string, string[]>()
  const rulePattern = /([^{}]+)\{([^}]*)\}/g
  let match: RegExpExecArray | null

  while ((match = rulePattern.exec(css)) !== null) {
    const selectors = match[1]
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean)
    const declarations = normalizeStyle([match[2]])
    if (!declarations) {
      continue
    }

    for (const selector of selectors) {
      const classMatch = selector.match(/^(?:[a-z0-9]+)?\.([a-z0-9_-]+)$/i)
      if (!classMatch) {
        continue
      }

      const className = classMatch[1]
      classStyles.set(className, [...(classStyles.get(className) ?? []), declarations])
    }
  }

  return classStyles
}

function normalizeStyle(chunks: string[]): string {
  return chunks
    .flatMap((chunk) => chunk.split(';'))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join('; ')
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function toGoogleDocsFriendlyHtml(html: string): string {
  return html.replace(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi, (_tableMatch, rawTableAttributes, innerHtml) => {
    const rowCount = countMatches(innerHtml, /<tr\b/gi)
    const cellCount = countMatches(innerHtml, /<(td|th)\b/gi)
    const isSingleCellTable = rowCount === 1 && cellCount === 1
    const tableStyle = extractAttribute(rawTableAttributes, 'style')
    const inferredTableWidth = normalizeDimension(extractStyleProperty(tableStyle, 'width')) ?? (isSingleCellTable ? '360' : undefined)

    let nextTableAttributes = rawTableAttributes
    nextTableAttributes = upsertAttribute(nextTableAttributes, 'border', '1')
    nextTableAttributes = upsertAttribute(nextTableAttributes, 'cellspacing', '0')
    nextTableAttributes = upsertAttribute(nextTableAttributes, 'cellpadding', '0')

    if (hasAutoCentering(tableStyle)) {
      nextTableAttributes = upsertAttribute(nextTableAttributes, 'align', 'center')
    }
    if (inferredTableWidth) {
      nextTableAttributes = upsertAttribute(nextTableAttributes, 'width', inferredTableWidth)
    }

    const nextInnerHtml = innerHtml.replace(
      /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi,
      (_cellMatch, tagName, rawCellAttributes, cellContent) => {
        const cellStyle = extractAttribute(rawCellAttributes, 'style')
        const backgroundColor = normalizeColor(extractStyleProperty(cellStyle, 'background-color'))
        const borderColor = normalizeColor(extractStyleProperty(cellStyle, 'border-color'))
        const textAlign = normalizeTextAlign(extractStyleProperty(cellStyle, 'text-align'))
        const inferredTextAlign = textAlign ?? (isSingleCellTable ? 'center' : undefined)
        const verticalAlign = normalizeTextAlign(extractStyleProperty(cellStyle, 'vertical-align'))
        const width =
          normalizeDimension(extractStyleProperty(cellStyle, 'width')) ??
          (isSingleCellTable ? inferredTableWidth : undefined)

        let nextCellAttributes = rawCellAttributes
        if (backgroundColor) {
          nextCellAttributes = upsertAttribute(nextCellAttributes, 'bgcolor', backgroundColor)
        }
        if (borderColor) {
          nextCellAttributes = upsertAttribute(nextCellAttributes, 'bordercolor', borderColor)
        }
        if (inferredTextAlign) {
          nextCellAttributes = upsertAttribute(nextCellAttributes, 'align', inferredTextAlign)
        }
        if (verticalAlign) {
          nextCellAttributes = upsertAttribute(nextCellAttributes, 'valign', verticalAlign)
        }
        if (width) {
          nextCellAttributes = upsertAttribute(nextCellAttributes, 'width', width)
        }

        const nextCellContent = inferredTextAlign
          ? cellContent.replace(/<p\b([^>]*)>/gi, (paragraphMatch, rawParagraphAttributes) => {
              if (/\salign=/i.test(rawParagraphAttributes)) {
                return paragraphMatch
              }

              return `<p${rawParagraphAttributes} align="${inferredTextAlign}">`
            })
          : cellContent

        return `<${tagName}${nextCellAttributes}>${nextCellContent}</${tagName}>`
      }
    )

    if (isSingleCellTable) {
      const singleCellMatch = nextInnerHtml.match(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/i)
      if (singleCellMatch) {
        const [, tagName, singleCellAttributes, singleCellContent] = singleCellMatch
        return buildCenteredSingleCellTable(tagName, singleCellAttributes, singleCellContent)
      }
    }

    return `<table${nextTableAttributes}>${nextInnerHtml}</table>`
  })
}

function stripSceneDividerMarkersForExport(html: string): string {
  return html
    .replace(
      /<div\b[^>]*data-type=(["'])scene-divider\1[^>]*><\/div>\s*(<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)?/gi,
      ''
    )
    .replace(/<div\b[^>]*data-type=(["'])scene-divider\1[^>]*><\/div>/gi, '')
}

function buildCenteredSingleCellTable(tagName: string, cellAttributes: string, cellContent: string): string {
  const cellWidth = normalizeDimension(extractAttribute(cellAttributes, 'width')) ?? '360'

  return `<table border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;width:100%"><tr><td style="border:none;padding:0"></td><${tagName}${cellAttributes.replace(/\swidth=(["'])(.*?)\1/i, '')} width="${cellWidth}">${cellContent}</${tagName}><td style="border:none;padding:0"></td></tr></table>`
}

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0
}

function extractAttribute(rawAttributes: string, name: string): string | undefined {
  const attributePattern = new RegExp(`\\s${name}=(["'])(.*?)\\1`, 'i')
  return rawAttributes.match(attributePattern)?.[2]
}

function upsertAttribute(rawAttributes: string, name: string, value: string): string {
  const attributePattern = new RegExp(`\\s${name}=(["'])(.*?)\\1`, 'i')

  if (attributePattern.test(rawAttributes)) {
    return rawAttributes.replace(attributePattern, ` ${name}="${escapeHtmlAttribute(value)}"`)
  }

  return `${rawAttributes} ${name}="${escapeHtmlAttribute(value)}"`
}

function extractStyleProperty(style: string | undefined, property: string): string | undefined {
  if (!style) {
    return undefined
  }

  const normalizedProperty = property.trim().toLowerCase()
  for (const declaration of style.split(';')) {
    const [rawName, ...rawValueParts] = declaration.split(':')
    if (!rawName || rawValueParts.length === 0) {
      continue
    }

    if (rawName.trim().toLowerCase() === normalizedProperty) {
      return rawValueParts.join(':').trim()
    }
  }

  return undefined
}

function hasAutoCentering(style: string | undefined): boolean {
  const normalized = style?.replace(/\s+/g, '').toLowerCase() ?? ''
  return normalized.includes('margin-left:auto') && normalized.includes('margin-right:auto')
}

function normalizeColor(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }

  const normalized = value.trim()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(normalized)) {
    return normalized.toUpperCase()
  }

  const rgbMatch = normalized.match(/^rgb\s*\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (!rgbMatch) {
    return undefined
  }

  return `#${rgbMatch
    .slice(1)
    .map((component) => Number(component).toString(16).padStart(2, '0').toUpperCase())
    .join('')}`
}

function normalizeTextAlign(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase()
  return normalized && ['left', 'center', 'right', 'justify', 'top', 'middle', 'bottom'].includes(normalized)
    ? normalized
    : undefined
}

function normalizeDimension(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }

  const match = value.trim().match(/^(\d+(?:\.\d+)?)(px|pt)?$/i)
  if (!match) {
    return undefined
  }

  return `${Math.round(Number(match[1]))}`
}
