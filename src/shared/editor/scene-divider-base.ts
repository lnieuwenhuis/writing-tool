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
        default: '',
        parseHTML: (element) => element.getAttribute('data-scene-divider-id') ?? ''
      },
      label: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-scene-divider-label') ?? ''
      },
      summary: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-scene-divider-summary') ?? ''
      },
      status: {
        default: 'todo',
        parseHTML: (element) => element.getAttribute('data-scene-divider-status') ?? 'todo'
      },
      completed: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-scene-divider-completed') === 'true'
      }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-type="scene-divider"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    const { beatId, label, summary, status, completed, ...rest } = HTMLAttributes

    return [
      'div',
      mergeAttributes(rest, {
        'data-type': 'scene-divider',
        'data-scene-divider-id': beatId,
        'data-scene-divider-label': label,
        'data-scene-divider-summary': summary,
        'data-scene-divider-status': status,
        'data-scene-divider-completed': String(completed)
      })
    ]
  }
})
