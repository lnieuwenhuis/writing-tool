import { useState } from 'react'
import type { NodeViewProps } from '@tiptap/react'
import { NodeViewWrapper } from '@tiptap/react'
import type { SceneBeatStatus } from '@shared/types'
import { normalizeSceneBeatStatus } from '@shared/utils'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/cn'
import { TextArea } from '../../common/ui'

export function SceneDividerView({
  node,
  updateAttributes,
  deleteNode,
  selected
}: NodeViewProps): JSX.Element {
  const summary = typeof node.attrs.summary === 'string' ? node.attrs.summary : ''
  const status = normalizeSceneBeatStatus(node.attrs.status, node.attrs.completed)
  const [expanded, setExpanded] = useState(() => !summary.trim() && status !== 'done')
  const summaryPreview =
    summary.trim() || 'No beat written yet. Expand this marker to plan the scene.'

  return (
    <NodeViewWrapper
      as="div"
      data-type="scene-divider"
      data-scene-divider-id={node.attrs.beatId}
      className={cn(
        'my-5 border shadow-sm transition',
        expanded ? 'rounded-2xl px-4 py-4' : 'rounded-xl px-3 py-2.5',
        selected
          ? 'border-accent/45 bg-accentMuted/55 shadow-[0_0_0_1px_rgba(99,102,241,0.15)]'
          : 'border-accent/25 bg-accentMuted/45'
      )}
    >
      {expanded ? (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent/80">
                Beat
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['todo', 'wip', 'done'] as SceneBeatStatus[]).map((nextStatus) => (
                <button
                  key={nextStatus}
                  type="button"
                  className={cn(
                    'inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium transition',
                    status === nextStatus
                      ? getBeatStatusBadgeClasses(nextStatus)
                      : 'border-border bg-panelAlt/95 text-textMuted hover:border-accent/40 hover:bg-panel hover:text-text'
                  )}
                  onClick={() => updateAttributes({ status: nextStatus })}
                >
                  {getBeatStatusLabel(nextStatus)}
                </button>
              ))}

              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-panelAlt/95 px-3 py-1 text-xs font-medium text-textMuted transition hover:border-accent/40 hover:bg-panel hover:text-text"
                onClick={() => setExpanded(false)}
              >
                <ChevronUp className="h-3.5 w-3.5" />
                Collapse
              </button>

              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-panelAlt/95 px-3 py-1 text-xs font-medium text-danger transition hover:border-danger/50 hover:bg-danger/10"
                onClick={() => deleteNode()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-textMuted">
                Beat
              </div>
              <TextArea
                rows={3}
                value={summary}
                placeholder="Summarize what this scene needs to accomplish. Draft the actual prose below this card."
                className="resize-none border-accent/20 bg-panelAlt/95 text-text placeholder:text-textMuted"
                onChange={(event) => updateAttributes({ summary: event.target.value })}
              />
            </div>
          </div>

          <div className="mt-3 text-xs text-textMuted">
            Draft the scene under this card. The beat note stays separate from your prose word count.
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]',
              getBeatStatusBadgeClasses(status)
            )}
          >
            {getBeatStatusLabel(status)}
          </span>

          <button
            type="button"
            className="min-w-0 flex-1 rounded-lg border border-border bg-panelAlt/95 px-3 py-2 text-left text-sm text-text transition hover:border-accent/40 hover:bg-panel"
            onClick={() => setExpanded(true)}
          >
            <span className="block truncate">{summaryPreview}</span>
          </button>

          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-panelAlt/95 px-3 py-1 text-xs font-medium text-textMuted transition hover:border-accent/40 hover:bg-panel hover:text-text"
            onClick={() => setExpanded(true)}
          >
            <ChevronDown className="h-3.5 w-3.5" />
            Expand
          </button>

          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-panelAlt/95 px-3 py-1 text-xs font-medium text-danger transition hover:border-danger/50 hover:bg-danger/10"
            onClick={() => deleteNode()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      )}
    </NodeViewWrapper>
  )
}

function getBeatStatusLabel(status: SceneBeatStatus): string {
  if (status === 'todo') {
    return 'Todo'
  }

  if (status === 'done') {
    return 'Done'
  }

  return 'WIP'
}

function getBeatStatusBadgeClasses(status: SceneBeatStatus): string {
  if (status === 'todo') {
    return 'border-border bg-panelAlt/95 text-text'
  }

  if (status === 'done') {
    return 'border-success/30 bg-success/15 text-success'
  }

  return 'border-accent/35 bg-accent/15 text-accent'
}
