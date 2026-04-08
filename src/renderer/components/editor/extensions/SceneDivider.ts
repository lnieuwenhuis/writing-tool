import { ReactNodeViewRenderer } from '@tiptap/react'
import { SceneDividerBase } from '@shared/editor/scene-divider-base'
import { SceneDividerView } from './SceneDividerView'

export const SceneDivider = SceneDividerBase.extend({
  addNodeView() {
    return ReactNodeViewRenderer(SceneDividerView)
  }
})
