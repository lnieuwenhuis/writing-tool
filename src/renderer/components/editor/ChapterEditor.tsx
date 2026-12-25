import { useEffect, useMemo, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { nanoid } from 'nanoid'
import {
  AlertTriangle,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  History,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RefreshCcw,
  Undo2
} from 'lucide-react'
import {
  EMPTY_DOC,
  reconcileSceneBeatsWithContent,
  type Chapter,
  type SceneBeat
} from '@shared/types'
import { createRichTextBaseExtensions } from '@shared/editor/rich-text-extensions'
import { formatDateLabel } from '@shared/utils'
import { Button, EmptyState, Input, Select } from '../common/ui'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'
import { ChapterHistoryModal } from './ChapterHistoryModal'
import { SceneDivider } from './extensions/SceneDivider'

export function ChapterEditor(): JSX.Element {
  const currentChapter = useAppStore((state) => state.currentChapter)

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

  return <ChapterEditorWorkspace key={currentChapter.id} currentChapter={currentChapter} />
}

function ChapterEditorWorkspace({ currentChapter }: { currentChapter: Chapter }): JSX.Element {
  const isChapterDirty = useAppStore((state) => state.isChapterDirty)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const settings = useAppStore((state) => state.settings)
  const saveState = useAppStore((state) => state.saveState)
  const saveError = useAppStore((state) => state.saveError)
  const saveErrorChapterId = useAppStore((state) => state.saveErrorChapterId)
  const chapterConflict = useAppStore((state) => state.chapterConflict)
  const updateCurrentChapter = useAppStore((state) => state.updateCurrentChapter)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)
  const resolveChapterConflict = useAppStore((state) => state.resolveChapterConflict)
  const [historyOpen, setHistoryOpen] = useState(false)
  const chapterContentKey = useMemo(
    () => JSON.stringify(currentChapter.content ?? EMPTY_DOC),
    [currentChapter.content]
  )

  const editor = useEditor({
    content: currentChapter.content ?? EMPTY_DOC,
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
    if (!editor || isChapterDirty) {
      return
    }

    const nextContent = currentChapter.content ?? EMPTY_DOC
    if (JSON.stringify(editor.getJSON()) === JSON.stringify(nextContent)) {
      return
    }

    editor.commands.setContent(nextContent, false)
  }, [chapterContentKey, currentChapter.id, editor, isChapterDirty])

  useEffect(() => {
    if (!settings || !isChapterDirty || saveState === 'conflict' || saveState === 'error') {
      return
    }

    const timeout = window.setTimeout(() => {
      void saveCurrentChapter()
    }, settings.autoSaveIntervalMs)

    return () => window.clearTimeout(timeout)
  }, [currentChapter, isChapterDirty, saveCurrentChapter, saveState, settings])

  useEffect(() => {
    const onBlur = (): void => {
      const state = useAppStore.getState()
      if (state.isChapterDirty && state.saveState !== 'conflict') {
        void saveCurrentChapter()
      }
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [saveCurrentChapter])

  const todaySession = recentSessions[0]
  const todayWords = todaySession?.date === localDate() ? todaySession.wordsWritten : 0
  const recentEntries = recentSessions.slice(0, 5)

  const beatSummary = useMemo(
    () => currentChapter.sceneBeats.filter((beat) => beat.status === 'done').length,
    [currentChapter.sceneBeats]
  )
  const beatProgressLabel = currentChapter.sceneBeats.length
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
    if (!editor) {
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

  const showErrorForCurrentChapter =
    saveState === 'error' && (!saveErrorChapterId || saveErrorChapterId === currentChapter.id)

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

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" type="button" onClick={handleAddBeat} disabled={!editor}>
              Add Beat
            </Button>
            <Button variant="secondary" type="button" onClick={() => setHistoryOpen(true)}>
              <History className="mr-2 h-4 w-4" />
              History
            </Button>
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
            <div className="flex min-w-[140px] items-center justify-end gap-2 text-right text-sm">
              {saveState === 'saving' ? <span className="text-textMuted">Saving...</span> : null}
              {saveState === 'saved' && !isChapterDirty ? (
                <span className="text-success">Saved</span>
              ) : null}
              {saveState === 'idle' && isChapterDirty ? (
                <span className="text-warning">Unsaved changes</span>
              ) : null}
              {saveState === 'conflict' ? (
                <span className="font-medium text-warning">Conflict detected</span>
              ) : null}
              {showErrorForCurrentChapter ? (
                <>
                  <span className="text-danger" title={saveError}>
                    Save failed
                  </span>
                  <Button
                    variant="secondary"
                    type="button"
                    className="h-7 px-2 text-xs"
                    onClick={() => void saveCurrentChapter()}
                  >
                    <RefreshCcw className="mr-1 h-3 w-3" />
                    Retry
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {chapterConflict ? (
        <div
          role="alert"
          className="border-b border-warning/40 bg-warning/10 px-6 py-4 text-sm text-text"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
              <div>
                <div className="font-semibold">External edit conflict detected</div>
                <p className="mt-1 text-textMuted">{chapterConflict.message}</p>
                <div className="mt-2 flex flex-wrap gap-4 text-xs text-textMuted">
                  <span>Your draft: {currentChapter.wordCount} words</span>
                  <span>
                    Disk version: {chapterConflict.diskChapter.wordCount} words (updated{' '}
                    {new Date(chapterConflict.diskChapter.updatedAt).toLocaleString()})
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => void resolveChapterConflict('keep-mine')}
              >
                Keep My Version
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => void resolveChapterConflict('use-disk')}
              >
                Load Disk Version
              </Button>
              <Button variant="ghost" type="button" onClick={() => setHistoryOpen(true)}>
                Inspect History
              </Button>
            </div>
          </div>
        </div>
      ) : null}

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

      <ChapterHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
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
