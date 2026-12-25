import type { JSONContent } from '@tiptap/core'
import type { SceneBeat, SceneBeatStatus } from './types'

export function calculateWordCount(content?: JSONContent): number {
  const text = extractText(content)
  if (!text.trim()) {
    return 0
  }

  return text.trim().split(/\s+/).filter(Boolean).length
}

export function extractText(content?: JSONContent): string {
  if (!content) {
    return ''
  }

  const blocks: string[] = []

  const extractInline = (node: JSONContent | string | undefined): string => {
    if (!node) {
      return ''
    }
    if (typeof node === 'string') {
      return node
    }
    if (node.type === 'hardBreak') {
      return '\n'
    }
    if (node.type === 'text' && typeof node.text === 'string') {
      return node.text
    }
    if (!node.content) {
      return ''
    }
    return node.content.map((child) => extractInline(child)).join('')
  }

  const walkBlocks = (node: JSONContent | undefined): void => {
    if (!node) {
      return
    }

    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
      const inline = extractInline(node)
      if (inline) {
        blocks.push(inline)
      }
      return
    }

    if (node.type === 'text' && typeof node.text === 'string') {
      blocks.push(node.text)
      return
    }

    node.content?.forEach((child) => walkBlocks(child))
  }

  walkBlocks(content)
  return blocks.join('\n')
}

export function extractSceneDividers(
  content?: JSONContent
): { beatId: string; label?: string; summary?: string; status?: SceneBeatStatus }[] {
  const dividers: { beatId: string; label?: string; summary?: string; status?: SceneBeatStatus }[] = []

  const walk = (node?: JSONContent): void => {
    if (!node) {
      return
    }

    if (node.type === 'sceneDivider') {
      const beatId = typeof node.attrs?.beatId === 'string' ? node.attrs.beatId : ''
      const label = typeof node.attrs?.label === 'string' ? node.attrs.label : undefined
      const summary = typeof node.attrs?.summary === 'string' ? node.attrs.summary : undefined
      const rawStatus = typeof node.attrs?.status === 'string' ? node.attrs.status : undefined
      const completed =
        node.attrs?.completed === true ||
        node.attrs?.completed === false ||
        node.attrs?.completed === 'true'
          ? node.attrs?.completed === true || node.attrs?.completed === 'true'
          : undefined
      const status = normalizeSceneBeatStatus(rawStatus, completed)
      if (beatId) {
        dividers.push({ beatId, label, summary, status })
      }
    }

    node.content?.forEach((child) => walk(child))
  }

  walk(content)
  return dividers
}

export function reconcileSceneBeatsWithContent(
  sceneBeats: SceneBeat[],
  content?: JSONContent
): SceneBeat[] {
  const existingById = new Map(sceneBeats.map((beat) => [beat.id, beat]))
  const dividers = extractSceneDividers(content)
  const dividerIds = new Set(dividers.map((divider) => divider.beatId))

  const reconciled: SceneBeat[] = dividers.map((divider) => {
    const existing = existingById.get(divider.beatId)
    return normalizeSceneBeat({
      id: divider.beatId,
      summary: divider.summary ?? existing?.summary,
      status: divider.status ?? existing?.status,
      label: divider.label ?? existing?.label,
      sceneDividerNodeId: divider.beatId
    })
  })

  // Keep planner-only beats that do not currently have a scene divider in the editor.
  // Divider-backed beats are removed when their node disappears from the document.
  sceneBeats.forEach((beat) => {
    if (dividerIds.has(beat.id) || beat.sceneDividerNodeId) {
      return
    }

    reconciled.push(normalizeSceneBeat(beat))
  })

  return reconciled
}

export function normalizeSceneBeatStatus(
  status: unknown,
  completed?: unknown
): SceneBeatStatus {
  if (typeof status === 'string') {
    const normalizedStatus = status.trim().toLowerCase()
    if (normalizedStatus === 'todo' || normalizedStatus === 'wip' || normalizedStatus === 'done') {
      return normalizedStatus
    }
  }

  if (completed === true || completed === 'true') {
    return 'done'
  }

  if (completed === false || completed === 'false') {
    return 'wip'
  }

  return 'todo'
}

export function normalizeSceneBeat(
  beat: Partial<SceneBeat> & {
    id: string
    completed?: unknown
  }
): SceneBeat {
  return {
    id: beat.id,
    summary: typeof beat.summary === 'string' ? beat.summary : undefined,
    status: normalizeSceneBeatStatus(beat.status, beat.completed),
    sceneDividerNodeId:
      typeof beat.sceneDividerNodeId === 'string' && beat.sceneDividerNodeId.trim()
        ? beat.sceneDividerNodeId
        : undefined,
    label: typeof beat.label === 'string' && beat.label.trim() ? beat.label : undefined
  }
}

export function formatDateLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric'
  })
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
