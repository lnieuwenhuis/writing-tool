import { useState } from 'react'
import type { NodeViewProps } from '@tiptap/react'
import { NodeViewWrapper } from '@tiptap/react'
import { CheckCircle2, ChevronDown, ChevronUp, Circle, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/cn'
import { Input, TextArea } from '../../common/ui'

export function SceneDividerView({
  node,
  updateAttributes,
  deleteNode,
  selected
}: NodeViewProps): JSX.Element {
  const label = typeof node.attrs.label === 'string' ? node.attrs.label : ''
  const summary = typeof node.attrs.summary === 'string' ? node.attrs.summary : ''
  const completed = node.attrs.completed === true || node.attrs.completed === 'true'
  const [expanded, setExpanded] = useState(() => !summary.trim() && !completed)

  return (
    <NodeViewWrapper
      as="div"
      data-type="scene-divider"
      data-scene-divider-id={node.attrs.beatId}
      className={cn(
        'my-6 rounded-2xl border px-4 py-4 shadow-sm transition',
        selected
          ? 'border-accent/50 bg-accentMuted/70 shadow-[0_0_0_1px_rgba(99,102,241,0.15)]'
          : 'border-accent/20 bg-accentMuted/40'
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent/80">
            Scene Beat
          </div>
          <div className="mt-1 text-sm font-medium text-text">
            {label.trim() || 'Untitled scene'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition',
              completed
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-border bg-panel/80 text-textMuted hover:border-accent/40 hover:text-text'
            )}
            onClick={() => updateAttributes({ completed: !completed })}
          >
            {completed ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Circle className="h-3.5 w-3.5" />
            )}
            {completed ? 'Complete' : 'Mark Complete'}
          </button>

          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-panel/80 px-3 py-1 text-xs font-medium text-textMuted transition hover:border-accent/40 hover:text-text"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {expanded ? 'Collapse' : 'Expand'}
          </button>

          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-danger/20 bg-white/80 px-3 py-1 text-xs font-medium text-danger transition hover:border-danger/40"
            onClick={() => deleteNode()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-4 space-y-3">
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-textMuted">
              Scene Label
            </div>
            <Input
              value={label}
              placeholder="Scene title"
              className="border-accent/20 bg-white/85"
              onChange={(event) => updateAttributes({ label: event.target.value })}
            />
          </div>

          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-textMuted">
              Beat
            </div>
            <TextArea
              rows={3}
              value={summary}
              placeholder="Summarize what this scene needs to accomplish. Draft the actual prose below this card."
              className="resize-none border-accent/20 bg-white/85"
              onChange={(event) => updateAttributes({ summary: event.target.value })}
            />
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-white/70 bg-white/75 px-3 py-2 text-sm text-text">
          {summary.trim() || 'No beat written yet. Expand this card to plan the scene.'}
        </div>
      )}

      <div className="mt-3 text-xs text-textMuted">
        Draft the scene under this card. The beat note stays separate from your prose word count.
      </div>
    </NodeViewWrapper>
  )
}
