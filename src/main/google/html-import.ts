export function htmlToStructuredText(html: string): string {
  const normalized = html.replace(/\r\n/g, '\n').replace(/\n/g, ' ')

  const withBlocks = normalized
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*td\s*>\s*<\s*td[^>]*>/gi, ': ')
    .replace(/<\s*\/\s*th\s*>\s*<\s*th[^>]*>/gi, ': ')
    .replace(/<\s*h([1-6])[^>]*>([\s\S]*?)<\s*\/\s*h\1\s*>/gi, (_match, level, content) => {
      return `\n${'#'.repeat(Number(level))} ${extractInlineText(content)}\n`
    })
    .replace(/<\s*blockquote[^>]*>([\s\S]*?)<\s*\/\s*blockquote\s*>/gi, (_match, content) => {
      return `\n> ${extractInlineText(content).replace(/\n+/g, '\n> ')}\n`
    })
    .replace(/<\s*li[^>]*>([\s\S]*?)<\s*\/\s*li\s*>/gi, (_match, content) => {
      return `\n- ${extractInlineText(content)}`
    })
    .replace(/<\s*tr[^>]*>([\s\S]*?)<\s*\/\s*tr\s*>/gi, (_match, content) => {
      return `\n${extractInlineText(content)}\n`
    })
    .replace(/<\s*(p|div|section|article|ul|ol|table|thead|tbody|tfoot)[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, (_match, _tag, content) => {
      return `\n${extractInlineText(content)}\n`
    })

  return decodeHtmlEntities(stripTags(withBlocks))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function extractInlineText(html: string): string {
  return decodeHtmlEntities(stripTags(html))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function stripTags(html: string): string {
  return html
    .replace(/<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<[^>]+>/g, '')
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

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&#(\d+);/g, (_match, code) => safeFromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => safeFromCodePoint(Number.parseInt(code, 16)))
}
