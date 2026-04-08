import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import Typography from '@tiptap/extension-typography'
import { generateHTML, generateJSON } from '@tiptap/html'
import type { JSONContent } from '@tiptap/core'

const extensions = [
  StarterKit.configure({
    heading: {
      levels: [1, 2, 3]
    }
  }),
  Placeholder,
  CharacterCount,
  Typography
]

export function htmlToTipTap(html: string): JSONContent {
  return generateJSON(html, extensions)
}

export function tipTapToHtml(content: JSONContent): string {
  return generateHTML(content, extensions)
}
