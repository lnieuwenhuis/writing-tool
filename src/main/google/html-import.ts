export function htmlToStructuredText(html: string): string {
  // Remove style/script blocks first, convert structural tags while preserving raw entity escapes,
  // strip remaining HTML tags once, and decode HTML entities last so literal "&lt;tag&gt;" survives.
  const cleaned = html
    .replace(/<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n/g, ' ')

  const withBlocks = cleaned
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*td\s*>\s*<\s*td[^>]*>/gi, ': ')
    .replace(/<\s*\/\s*th\s*>\s*<\s*th[^>]*>/gi, ': ')
    .replace(/<\s*h([1-6])[^>]*>([\s\S]*?)<\s*\/\s*h\1\s*>/gi, (_match, level, content) => {
      return `\n${'#'.repeat(Number(level))} ${stripHtmlTags(content).trim()}\n`
    })
    .replace(/<\s*blockquote[^>]*>([\s\S]*?)<\s*\/\s*blockquote\s*>/gi, (_match, content) => {
      return `\n> ${stripHtmlTags(content).trim().replace(/\n+/g, '\n> ')}\n`
    })
    .replace(/<\s*li[^>]*>([\s\S]*?)<\s*\/\s*li\s*>/gi, (_match, content) => {
      return `\n- ${stripHtmlTags(content).trim()}`
    })
    .replace(/<\s*tr[^>]*>([\s\S]*?)<\s*\/\s*tr\s*>/gi, (_match, content) => {
      return `\n${stripHtmlTags(content).trim()}\n`
    })
    .replace(
      /<\s*(p|div|section|article|ul|ol|table|thead|tbody|tfoot)[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi,
      (_match, _tag, content) => {
        return `\n${stripHtmlTags(content).trim()}\n`
      }
    )

  return decodeHtmlEntities(stripHtmlTags(withBlocks))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]+>/g, '')
}

function safeFromCodePoint(codePoint: number): string {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
    return ''
  }
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
    return ''
  }
  return String.fromCodePoint(codePoint)
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
}

function decodeHtmlEntities(value: string): string {
  // Single-pass decoding so "&amp;lt;tag&amp;gt;" decodes once to "&lt;tag&gt;" rather than recursively.
  return value.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(nbsp|amp|lt|gt|quot|apos));/gi,
    (match, hexCode?: string, decCode?: string, named?: string) => {
      if (hexCode) {
        return safeFromCodePoint(Number.parseInt(hexCode, 16))
      }
      if (decCode) {
        return safeFromCodePoint(Number.parseInt(decCode, 10))
      }
      if (named) {
        return NAMED_ENTITIES[named.toLowerCase()] ?? match
      }
      return match
    }
  )
}
