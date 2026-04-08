import type { JSONContent } from '@tiptap/core'
import type { SceneBeat } from './types'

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

  const parts: string[] = []

  const walk = (node: JSONContent | string | undefined): void => {
    if (!node) {
      return
    }

    if (typeof node === 'string') {
      parts.push(node)
      return
    }

    if (node.type === 'text' && typeof node.text === 'string') {
      parts.push(node.text)
    }

    if (node.content) {
      node.content.forEach((child) => walk(child))
    }
  }

  walk(content)
  return parts.join(' ')
}

export function extractSceneDividers(
  content?: JSONContent
): { beatId: string; label: string; summary?: string; completed?: boolean }[] {
  const dividers: { beatId: string; label: string; summary?: string; completed?: boolean }[] = []

  const walk = (node?: JSONContent): void => {
    if (!node) {
      return
    }

    if (node.type === 'sceneDivider') {
      const beatId = typeof node.attrs?.beatId === 'string' ? node.attrs.beatId : ''
      const label = typeof node.attrs?.label === 'string' ? node.attrs.label : 'Scene'
      const summary = typeof node.attrs?.summary === 'string' ? node.attrs.summary : undefined
      const completed =
        node.attrs?.completed === true ||
        node.attrs?.completed === false ||
        node.attrs?.completed === 'true'
          ? node.attrs?.completed === true || node.attrs?.completed === 'true'
          : undefined
      if (beatId) {
        dividers.push({ beatId, label, summary, completed })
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

  return dividers.map((divider) => {
    const existing = existingById.get(divider.beatId)
    return {
      id: divider.beatId,
      label: divider.label.trim() || existing?.label || 'Untitled scene',
      summary: divider.summary ?? existing?.summary,
      completed: divider.completed ?? existing?.completed ?? false,
      sceneDividerNodeId: divider.beatId
    }
  })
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
