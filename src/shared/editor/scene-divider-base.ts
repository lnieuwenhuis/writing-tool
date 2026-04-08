import { Node, mergeAttributes } from '@tiptap/core'

export const SceneDividerBase = Node.create({
  name: 'sceneDivider',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      beatId: {
        default: ''
      },
      label: {
        default: 'Scene'
      },
      summary: {
        default: ''
      },
      completed: {
        default: false
      }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-type="scene-divider"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    const { beatId, label, summary, completed, ...rest } = HTMLAttributes

    return [
      'div',
      mergeAttributes(rest, {
        'data-type': 'scene-divider',
        'data-scene-divider-id': beatId,
        'data-scene-divider-label': label,
        'data-scene-divider-summary': summary,
        'data-scene-divider-completed': String(completed)
      })
    ]
  }
})
