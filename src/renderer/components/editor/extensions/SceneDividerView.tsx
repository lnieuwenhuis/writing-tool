import type { NodeViewProps } from '@tiptap/react'
import { NodeViewWrapper } from '@tiptap/react'

export function SceneDividerView({ node }: NodeViewProps): JSX.Element {
  return (
    <NodeViewWrapper
      as="div"
      data-type="scene-divider"
      data-scene-divider-id={node.attrs.beatId}
      className="my-6 rounded-2xl border border-accent/20 bg-accentMuted/40 px-4 py-3 text-center text-sm font-medium text-accent"
    >
      ─── [ Scene: {node.attrs.label} ] ───
    </NodeViewWrapper>
  )
}
