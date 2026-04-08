import { useEffect, useMemo, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { nanoid } from 'nanoid'
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Undo2
} from 'lucide-react'
import {
  EMPTY_DOC,
  reconcileSceneBeatsWithContent,
  type SceneBeat,
  type SceneBeatStatus
} from '@shared/types'
import { createRichTextBaseExtensions } from '@shared/editor/rich-text-extensions'
import { formatDateLabel } from '@shared/utils'
import { Button, EmptyState, Input, Select, TextArea } from '../common/ui'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'
import { SceneDivider } from './extensions/SceneDivider'

type RichTextEditor = ReturnType<typeof useEditor>

export function ChapterEditor(): JSX.Element {
  const currentChapter = useAppStore((state) => state.currentChapter)
  const isChapterDirty = useAppStore((state) => state.isChapterDirty)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const settings = useAppStore((state) => state.settings)
  const saveState = useAppStore((state) => state.saveState)
  const saveError = useAppStore((state) => state.saveError)
  const updateCurrentChapter = useAppStore((state) => state.updateCurrentChapter)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)
  const chapterContentKey = useMemo(
    () => JSON.stringify(currentChapter?.content ?? EMPTY_DOC),
    [currentChapter?.content]
  )

  const editor = useEditor({
    content: currentChapter?.content ?? EMPTY_DOC,
    extensions: [
      ...createRichTextBaseExtensions({
        sceneDividerExtension: SceneDivider
      }),
      Placeholder.configure({
        placeholder:
          'Write your prose here. Add a scene beat when you want a planning card before the next scene.'
      }),
      CharacterCount
    ],
    editorProps: {
      attributes: {
        class: 'max-w-none px-8 py-8 text-text'
      }
    },
    onUpdate: ({ editor: nextEditor }) => {
      const content = nextEditor.getJSON()

      updateCurrentChapter((chapter) => ({
        ...chapter,
        content,
        sceneBeats: reconcileSceneBeatsWithContent(chapter.sceneBeats, content)
      }))
    }
  })

  useEffect(() => {
    if (!editor || !currentChapter || isChapterDirty) {
      return
    }

    const nextContent = currentChapter.content ?? EMPTY_DOC
    if (JSON.stringify(editor.getJSON()) === JSON.stringify(nextContent)) {
      return
    }

    editor.commands.setContent(nextContent, false)
  }, [chapterContentKey, currentChapter?.id, editor, isChapterDirty])

  useEffect(() => {
    if (!currentChapter || !settings) {
      return
    }

    const timeout = window.setTimeout(() => {
      void saveCurrentChapter()
    }, settings.autoSaveIntervalMs)

    return () => window.clearTimeout(timeout)
  }, [currentChapter, saveCurrentChapter, settings])

  useEffect(() => {
    const onBlur = (): void => {
      void saveCurrentChapter()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [saveCurrentChapter])

  const todaySession = recentSessions[0]
  const todayWords = todaySession?.date === localDate() ? todaySession.wordsWritten : 0
  const recentEntries = recentSessions.slice(0, 5)

  const beatSummary = useMemo(
    () => currentChapter?.sceneBeats.filter((beat) => beat.status === 'done').length ?? 0,
    [currentChapter?.sceneBeats]
  )
  const beatProgressLabel = currentChapter?.sceneBeats.length
    ? `${beatSummary}/${currentChapter.sceneBeats.length} beats done`
    : 'No scene beats yet'

  const persistBeatContent = (sceneBeats: SceneBeat[]): void => {
    if (!editor) {
      return
    }

    const content = editor.getJSON()
    updateCurrentChapter((chapter) => ({
      ...chapter,
      content,
      sceneBeats: reconcileSceneBeatsWithContent(sceneBeats, content)
    }))
  }

  const handleAddBeat = (): void => {
    if (!editor || !currentChapter) {
      return
    }

    const beatId = nanoid(10)
    const nextBeat: SceneBeat = {
      id: beatId,
      summary: '',
      status: 'todo',
      sceneDividerNodeId: beatId
    }

    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'sceneDivider',
          attrs: {
            beatId,
            summary: '',
            status: nextBeat.status
          }
        },
        { type: 'paragraph' }
      ])
      .run()

    persistBeatContent([...currentChapter.sceneBeats, nextBeat])
    window.setTimeout(() => {
      void saveCurrentChapter()
    }, 0)
  }

  const handleUpdateBeat = (
    beatId: string,
    patch: Partial<Pick<SceneBeat, 'summary' | 'status'>>
  ): void => {
    const nodeUpdated = updateSceneDividerAttributes(editor, beatId, patch)

    updateCurrentChapter((chapter) => {
      const nextBeats = chapter.sceneBeats.map((beat) =>
        beat.id === beatId
          ? {
              ...beat,
              ...patch
            }
          : beat
      )

      if (!nodeUpdated || !editor) {
        return {
          ...chapter,
          sceneBeats: nextBeats
        }
      }

      const content = editor.getJSON()
      return {
        ...chapter,
        content,
        sceneBeats: reconcileSceneBeatsWithContent(nextBeats, content)
      }
    })
  }

  const handleDeleteBeat = (beatId: string): void => {
    const nodeDeleted = deleteSceneDividerByBeatId(editor, beatId)

    updateCurrentChapter((chapter) => {
      const nextBeats = chapter.sceneBeats.filter((beat) => beat.id !== beatId)

      if (!nodeDeleted || !editor) {
        return {
          ...chapter,
          sceneBeats: nextBeats
        }
      }

      const content = editor.getJSON()
      return {
        ...chapter,
        content,
        sceneBeats: reconcileSceneBeatsWithContent(nextBeats, content)
      }
    })

    window.setTimeout(() => {
      void saveCurrentChapter()
    }, 0)
  }

  const handlePlaceBeatMarker = (beatId: string): void => {
    if (!editor || !currentChapter) {
      return
    }

    const beat = currentChapter.sceneBeats.find((entry) => entry.id === beatId)
    if (!beat) {
      return
    }

    editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'sceneDivider',
          attrs: {
            beatId: beat.id,
            summary: beat.summary ?? '',
            status: beat.status
          }
        },
        { type: 'paragraph' }
      ])
      .run()

    const nextBeats = currentChapter.sceneBeats.map((entry) =>
      entry.id === beatId
        ? {
            ...entry,
            sceneDividerNodeId: beatId
          }
        : entry
    )

    persistBeatContent(nextBeats)
    window.setTimeout(() => {
      void saveCurrentChapter()
    }, 0)
  }

  if (!currentChapter) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState
            title="Open a chapter to draft"
            description="Your scene beats, editor, word count, and status controls appear here."
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border bg-panel px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <Input
              value={currentChapter.title}
              onChange={(event) => updateCurrentChapter({ title: event.target.value })}
              className="border-none bg-transparent px-0 text-2xl font-semibold focus:border-none"
            />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-textMuted">
              <span>{currentChapter.wordCount} words</span>
              <span>{todayWords} today</span>
              <span>{beatProgressLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Select
              value={currentChapter.status}
              onChange={(event) =>
                updateCurrentChapter({ status: event.target.value as typeof currentChapter.status })
              }
            >
              <option value="planned">Planned</option>
              <option value="scenes">Scene Beats</option>
              <option value="written">Written</option>
              <option value="revised">Revised</option>
            </Select>
            <div className="min-w-[120px] text-right text-sm text-textMuted">
              {saveState === 'saving' ? 'Saving...' : null}
              {saveState === 'saved' ? 'Saved' : null}
              {saveState === 'error' ? (saveError ?? 'Save failed') : null}
            </div>
          </div>
        </div>
      </div>

      <div className="border-b border-border bg-panelAlt px-6 py-3">
        <SceneBeatPlanner
          beats={currentChapter.sceneBeats}
          canAddBeat={Boolean(editor)}
          onAddBeat={handleAddBeat}
          onJumpToBeat={(beatId) => {
            const target = document.querySelector(`[data-scene-divider-id="${beatId}"]`)
            target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }}
          onUpdateBeat={handleUpdateBeat}
          onDeleteBeat={handleDeleteBeat}
          onPlaceBeatMarker={handlePlaceBeatMarker}
        />
      </div>

      <div className="border-b border-border bg-panel px-6 py-3">
        <Toolbar editor={editor} onSave={() => void saveCurrentChapter()} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-bg">
        <div
          className={cn(
            'mx-auto w-full',
            settings?.focusModeEnabled ? 'max-w-[700px]' : 'max-w-5xl'
          )}
        >
          <EditorContent editor={editor} />
        </div>
      </div>

      <div className="border-t border-border bg-panelAlt px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-4 text-sm text-textMuted">
        <span>Session goal: {todayWords} words today</span>
        <span>Status: {getChapterStatusLabel(currentChapter.status)}</span>
      </div>

          <div className="flex flex-wrap gap-2 text-xs text-textMuted">
            {recentEntries.map((entry) => (
              <span key={entry.date} className="rounded-full border border-border px-3 py-1">
                {formatDateLabel(entry.date)}: {entry.wordsWritten}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function SceneBeatPlanner({
  beats,
  canAddBeat,
  onAddBeat,
  onJumpToBeat,
  onUpdateBeat,
  onDeleteBeat,
  onPlaceBeatMarker
}: {
  beats: SceneBeat[]
  canAddBeat: boolean
  onAddBeat: () => void
  onJumpToBeat: (beatId: string) => void
  onUpdateBeat: (
    beatId: string,
    patch: Partial<Pick<SceneBeat, 'summary' | 'status'>>
  ) => void
  onDeleteBeat: (beatId: string) => void
  onPlaceBeatMarker: (beatId: string) => void
}): JSX.Element {
  const [editingBeatId, setEditingBeatId] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-text">Scene beats</div>
          <p className="mt-1 text-sm text-textMuted">
            Add a beat where a new scene starts. Write the plan inside the purple card, then draft
            the scene directly underneath it.
          </p>
        </div>
        <Button variant="secondary" onClick={onAddBeat} disabled={!canAddBeat}>
          Add Beat
        </Button>
      </div>

      {beats.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-panel px-4 py-3 text-sm text-textMuted">
          No scene beats yet. Place the cursor where a scene should begin, then add a beat to drop
          in a planning card.
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {beats.map((beat, index) => (
            <div
              key={beat.id}
              className={cn(
                'min-w-[260px] rounded-2xl border px-4 py-3 text-left transition',
                getBeatStatusCardClasses(beat.status)
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]',
                      getBeatStatusBadgeClasses(beat.status)
                    )}
                  >
                    {getBeatStatusLabel(beat.status)}
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-textMuted">
                    Beat {index + 1}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    type="button"
                    className="px-2 py-1 text-xs"
                    onClick={() =>
                      setEditingBeatId((currentId) => (currentId === beat.id ? null : beat.id))
                    }
                  >
                    {editingBeatId === beat.id ? 'Done' : 'Edit'}
                  </Button>
                  {!beat.sceneDividerNodeId ? (
                    <Button
                      variant="ghost"
                      type="button"
                      className="px-2 py-1 text-xs"
                      onClick={() => onPlaceBeatMarker(beat.id)}
                    >
                      Place Marker
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    type="button"
                    className="px-2 py-1 text-xs text-danger hover:bg-danger/10 hover:text-danger"
                    onClick={() => onDeleteBeat(beat.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>

              {editingBeatId === beat.id ? (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {(['todo', 'wip', 'done'] as SceneBeatStatus[]).map((status) => (
                      <button
                        key={status}
                        type="button"
                        className={cn(
                          'rounded-full border px-3 py-1.5 text-xs font-medium transition',
                          beat.status === status
                            ? getBeatStatusBadgeClasses(status)
                            : 'border-border bg-panel text-textMuted hover:border-accent/40 hover:text-text'
                        )}
                        onClick={() =>
                          onUpdateBeat(beat.id, {
                            status
                          })
                        }
                      >
                        {getBeatStatusLabel(status)}
                      </button>
                    ))}
                  </div>
                  <TextArea
                    rows={3}
                    value={beat.summary ?? ''}
                    placeholder="What should this scene accomplish?"
                    className="resize-none"
                    onChange={(event) =>
                      onUpdateBeat(beat.id, {
                        summary: event.target.value
                      })
                    }
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="mt-2 block w-full text-left"
                  onClick={() => onJumpToBeat(beat.id)}
                >
                  <div className="text-sm text-textMuted">
                    {beat.summary?.trim() ||
                      'Open the purple card to write the beat, then draft the prose below it.'}
                  </div>
                  <div className="mt-2 text-xs uppercase tracking-[0.12em] text-textMuted">
                    {beat.sceneDividerNodeId
                      ? 'Marker placed in draft'
                      : 'Planner only. Place the cursor in the draft, then click Place Marker.'}
                  </div>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Toolbar({
  editor,
  onSave
}: {
  editor: ReturnType<typeof useEditor>
  onSave: () => void
}): JSX.Element {
  const [selectionVersion, setSelectionVersion] = useState(0)

  useEffect(() => {
    if (!editor) {
      return
    }

    const notify = (): void => setSelectionVersion((value) => value + 1)
    editor.on('selectionUpdate', notify)
    editor.on('transaction', notify)

    return () => {
      editor.off('selectionUpdate', notify)
      editor.off('transaction', notify)
    }
  }, [editor])

  void selectionVersion

  const tableActive = editor?.isActive('table') ?? false
  const currentCellAttributes = editor?.isActive('tableHeader')
    ? editor.getAttributes('tableHeader')
    : editor?.getAttributes('tableCell')
  const currentCellStyle =
    typeof currentCellAttributes?.style === 'string' ? currentCellAttributes.style : undefined
  const currentFillColor = normalizeColorForInput(
    extractStyleProperty(currentCellStyle, 'background-color'),
    '#d9fbff'
  )
  const currentBorderColor = normalizeColorForInput(
    extractStyleProperty(currentCellStyle, 'border-color'),
    '#000000'
  )
  const currentTextAlign = extractStyleProperty(currentCellStyle, 'text-align') ?? 'left'

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToolbarButton
        label="Bold"
        active={editor?.isActive('bold') ?? false}
        onClick={() => editor?.chain().focus().toggleBold().run()}
        icon={<Bold className="h-4 w-4" />}
      />
      <ToolbarButton
        label="Italic"
        active={editor?.isActive('italic') ?? false}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
        icon={<Italic className="h-4 w-4" />}
      />
      <ToolbarButton
        label="H1"
        active={editor?.isActive('heading', { level: 1 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
        icon={<Heading1 className="h-4 w-4" />}
      />
      <ToolbarButton
        label="H2"
        active={editor?.isActive('heading', { level: 2 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        icon={<Heading2 className="h-4 w-4" />}
      />
      <ToolbarButton
        label="H3"
        active={editor?.isActive('heading', { level: 3 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
        icon={<Heading3 className="h-4 w-4" />}
      />
      <ToolbarButton
        label="Bullets"
        active={editor?.isActive('bulletList') ?? false}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}
        icon={<List className="h-4 w-4" />}
      />
      <ToolbarButton
        label="Numbered"
        active={editor?.isActive('orderedList') ?? false}
        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        icon={<ListOrdered className="h-4 w-4" />}
      />
      <ToolbarButton
        label="Quote"
        active={editor?.isActive('blockquote') ?? false}
        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
        icon={<Quote className="h-4 w-4" />}
      />
      <Button
        variant="secondary"
        type="button"
        onClick={() =>
          editor?.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run()
        }
      >
        Table
      </Button>
      <Button variant="secondary" type="button" onClick={() => insertSystemBox(editor)}>
        System Box
      </Button>
      {tableActive ? (
        <>
          <div className="mx-1 h-8 w-px bg-border" />
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().addRowBefore().run()}
          >
            + Row Above
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().addRowAfter().run()}
          >
            + Row Below
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => editor?.chain().focus().deleteRow().run()}
          >
            Delete Row
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().addColumnBefore().run()}
          >
            + Col Left
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().addColumnAfter().run()}
          >
            + Col Right
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => editor?.chain().focus().deleteColumn().run()}
          >
            Delete Col
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().mergeOrSplit().run()}
          >
            Merge/Split
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().toggleHeaderRow().run()}
          >
            Header Row
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => editor?.chain().focus().toggleHeaderColumn().run()}
          >
            Header Col
          </Button>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-panel px-3 py-2 text-sm text-textMuted">
            Fill
            <input
              type="color"
              value={currentFillColor}
              className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              onChange={(event) =>
                setCurrentCellStyle(editor, 'background-color', event.target.value)
              }
            />
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-panel px-3 py-2 text-sm text-textMuted">
            Border
            <input
              type="color"
              value={currentBorderColor}
              className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              onChange={(event) => setCurrentCellStyle(editor, 'border-color', event.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            type="button"
            onClick={() => setCurrentCellStyle(editor, 'background-color', undefined)}
          >
            Clear Fill
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => setCurrentCellStyle(editor, 'border-color', undefined)}
          >
            Clear Border
          </Button>
          <Select
            value={currentTextAlign}
            className="w-auto min-w-[112px]"
            onChange={(event) => setCurrentCellStyle(editor, 'text-align', event.target.value)}
          >
            <option value="left">Align Left</option>
            <option value="center">Align Center</option>
            <option value="right">Align Right</option>
          </Select>
          <Button
            variant="ghost"
            type="button"
            onClick={() => editor?.chain().focus().deleteTable().run()}
          >
            Delete Table
          </Button>
        </>
      ) : null}
      <ToolbarButton
        label="Undo"
        active={false}
        onClick={() => editor?.chain().focus().undo().run()}
        icon={<Undo2 className="h-4 w-4" />}
      />
      <ToolbarButton
        label="Redo"
        active={false}
        onClick={() => editor?.chain().focus().redo().run()}
        icon={<Redo2 className="h-4 w-4" />}
      />
      <div className="ml-auto">
        <Button variant="secondary" onClick={onSave}>
          Save
        </Button>
      </div>
    </div>
  )
}

function updateSceneDividerAttributes(
  editor: RichTextEditor,
  beatId: string,
  patch: Partial<Pick<SceneBeat, 'summary' | 'status'>>
): boolean {
  if (!editor) {
    return false
  }

  const { state, view } = editor
  const transaction = state.tr
  let updated = false

  state.doc.descendants((node, position) => {
    if (node.type.name !== 'sceneDivider' || node.attrs.beatId !== beatId) {
      return true
    }

    transaction.setNodeMarkup(position, undefined, {
      ...node.attrs,
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {})
    })
    updated = true
    return false
  })

  if (updated && transaction.docChanged) {
    view.dispatch(transaction)
  }

  return updated
}

function deleteSceneDividerByBeatId(editor: RichTextEditor, beatId: string): boolean {
  if (!editor) {
    return false
  }

  const { state, view } = editor
  let deleteFrom: number | undefined
  let deleteTo: number | undefined

  state.doc.descendants((node, position) => {
    if (node.type.name !== 'sceneDivider' || node.attrs.beatId !== beatId) {
      return true
    }

    deleteFrom = position
    deleteTo = position + node.nodeSize

    const trailingNode = state.doc.nodeAt(deleteTo)
    if (trailingNode?.type.name === 'paragraph' && trailingNode.content.size === 0) {
      deleteTo += trailingNode.nodeSize
    }

    return false
  })

  if (deleteFrom === undefined || deleteTo === undefined) {
    return false
  }

  view.dispatch(state.tr.delete(deleteFrom, deleteTo))
  return true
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
    return 'border-border bg-panel text-textMuted'
  }

  if (status === 'done') {
    return 'border-success/30 bg-success/10 text-success'
  }

  return 'border-accent/30 bg-accent/10 text-accent'
}

function getBeatStatusCardClasses(status: SceneBeatStatus): string {
  if (status === 'todo') {
    return 'border-border bg-panel hover:border-accent/40 hover:bg-white/60'
  }

  if (status === 'done') {
    return 'border-success/30 bg-success/10 text-text'
  }

  return 'border-accent/30 bg-accentMuted/35 text-text'
}

function ToolbarButton({
  label,
  icon,
  active,
  onClick
}: {
  label: string
  icon: JSX.Element
  active: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      className={cn(
        'rounded-xl border px-3 py-2 text-sm transition',
        active
          ? 'border-accent bg-accentMuted/50 text-accent'
          : 'border-border bg-panel text-textMuted'
      )}
      onClick={onClick}
      title={label}
    >
      {icon}
    </button>
  )
}

function localDate(): string {
  const date = new Date()
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
}

function insertSystemBox(editor: ReturnType<typeof useEditor>): void {
  editor
    ?.chain()
    .focus()
    .insertContent([
      {
        type: 'table',
        attrs: {
          style: 'margin-left: auto; margin-right: auto; width: 360px;'
        },
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                attrs: {
                  style:
                    'background-color: rgb(217, 251, 255); text-align: center; border: 1px solid rgb(0, 0, 0); font-weight: 700; width: 360px;'
                },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'System Notification',
                        marks: [{ type: 'bold' }]
                      }
                    ]
                  },
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'Write the system message here.',
                        marks: [{ type: 'bold' }]
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      {
        type: 'paragraph'
      }
    ])
    .run()
}

function setCurrentCellStyle(
  editor: ReturnType<typeof useEditor>,
  property: string,
  value: string | undefined
): void {
  if (!editor) {
    return
  }

  const cellType = editor.isActive('tableHeader') ? 'tableHeader' : 'tableCell'
  const currentAttributes = editor.getAttributes(cellType)
  const nextStyle = updateStyleProperty(
    typeof currentAttributes.style === 'string' ? currentAttributes.style : undefined,
    property,
    value
  )

  editor
    .chain()
    .focus()
    .setCellAttribute('style', nextStyle || null)
    .run()
}

function extractStyleProperty(style: string | undefined, property: string): string | undefined {
  if (!style) {
    return undefined
  }

  const normalizedProperty = property.trim().toLowerCase()
  for (const declaration of style.split(';')) {
    const [rawName, ...rawValueParts] = declaration.split(':')
    if (!rawName || rawValueParts.length === 0) {
      continue
    }

    if (rawName.trim().toLowerCase() === normalizedProperty) {
      return rawValueParts.join(':').trim()
    }
  }

  return undefined
}

function updateStyleProperty(
  style: string | undefined,
  property: string,
  value: string | undefined
): string | undefined {
  const nextProperties = new Map<string, string>()

  for (const declaration of style?.split(';') ?? []) {
    const [rawName, ...rawValueParts] = declaration.split(':')
    if (!rawName || rawValueParts.length === 0) {
      continue
    }

    const name = rawName.trim().toLowerCase()
    const currentValue = rawValueParts.join(':').trim()
    if (name && currentValue) {
      nextProperties.set(name, currentValue)
    }
  }

  const normalizedProperty = property.trim().toLowerCase()
  if (value && value.trim()) {
    nextProperties.set(normalizedProperty, value.trim())
  } else {
    nextProperties.delete(normalizedProperty)
  }

  const serialized = Array.from(nextProperties.entries())
    .map(([name, currentValue]) => `${name}: ${currentValue}`)
    .join('; ')

  return serialized || undefined
}

function normalizeColorForInput(value: string | undefined, fallback: string): string {
  if (!value) {
    return fallback
  }

  const hexMatch = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hexMatch) {
    const normalized = hexMatch[1]
    return normalized.length === 3
      ? `#${normalized
          .split('')
          .map((char) => `${char}${char}`)
          .join('')}`.toLowerCase()
      : `#${normalized.toLowerCase()}`
  }

  const rgbMatch = value.trim().match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (rgbMatch) {
    return `#${rgbMatch
      .slice(1)
      .map((component) => Number(component).toString(16).padStart(2, '0'))
      .join('')}`
  }

  return fallback
}
