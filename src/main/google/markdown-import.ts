import type { JSONContent } from '@tiptap/core'

export function markdownToTipTap(markdown: string): JSONContent {
  const lines = normalizeMarkdown(markdown).split('\n')
  const content: JSONContent[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    const trimmed = line.trim()

    if (!trimmed) {
      index += 1
      continue
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/)
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: {
          level: Math.min(3, headingMatch[1].length)
        },
        content: buildTextContent(cleanInlineMarkdown(headingMatch[2]))
      })
      index += 1
      continue
    }

    if (/^([-*])\s+/.test(trimmed)) {
      const items: JSONContent[] = []
      while (index < lines.length && /^([-*])\s+/.test(lines[index].trim())) {
        items.push(buildListItem(lines[index].trim().replace(/^[-*]\s+/, '')))
        index += 1
      }
      content.push({
        type: 'bulletList',
        content: items
      })
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: JSONContent[] = []
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(buildListItem(lines[index].trim().replace(/^\d+\.\s+/, '')))
        index += 1
      }
      content.push({
        type: 'orderedList',
        content: items
      })
      continue
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = []
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ''))
        index += 1
      }
      content.push({
        type: 'blockquote',
        content: quoteLines
          .join(' ')
          .split(/\n{2,}/)
          .filter(Boolean)
          .map((paragraph) => ({
            type: 'paragraph',
            content: buildTextContent(cleanInlineMarkdown(paragraph))
          }))
      })
      continue
    }

    const paragraphLines: string[] = []
    while (index < lines.length && lines[index].trim()) {
      if (
        /^(#{1,6})\s+/.test(lines[index].trim()) ||
        /^([-*])\s+/.test(lines[index].trim()) ||
        /^\d+\.\s+/.test(lines[index].trim()) ||
        /^>\s?/.test(lines[index].trim())
      ) {
        break
      }

      paragraphLines.push(lines[index].trim())
      index += 1
    }

    const paragraphText = cleanInlineMarkdown(paragraphLines.join(' '))
    if (paragraphText) {
      content.push({
        type: 'paragraph',
        content: buildTextContent(paragraphText)
      })
    }
  }

  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }]
  }
}

function buildListItem(text: string): JSONContent {
  return {
    type: 'listItem',
    content: [
      {
        type: 'paragraph',
        content: buildTextContent(cleanInlineMarkdown(text))
      }
    ]
  }
}

function buildTextContent(text: string): JSONContent[] {
  if (!text) {
    return []
  }

  return [
    {
      type: 'text',
      text
    }
  ]
}

function normalizeMarkdown(markdown: string): string {
  return markdown.replace(/\r\n/g, '\n').replace(/\t/g, '  ').trim()
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
