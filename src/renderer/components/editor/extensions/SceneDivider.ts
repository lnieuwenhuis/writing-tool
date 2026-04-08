import { Node, mergeAttributes } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { SceneDividerView } from './SceneDividerView'

export const SceneDivider = Node.create({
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
      }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-type="scene-divider"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'scene-divider',
        'data-scene-divider-id': HTMLAttributes.beatId
      })
    ]
  },
  addNodeView() {
    return ReactNodeViewRenderer(SceneDividerView)
  }
})
