import { useEffect, useMemo } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import Typography from '@tiptap/extension-typography'
import { nanoid } from 'nanoid'
import { Bold, Heading1, Heading2, Heading3, Italic, List, ListOrdered, Quote, Redo2, Undo2 } from 'lucide-react'
import { EMPTY_DOC, type SceneBeat } from '@shared/types'
import { formatDateLabel } from '@shared/utils'
import { Button, EmptyState, Input, Select } from '../common/ui'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { SceneDivider } from './extensions/SceneDivider'
import { cn } from '@renderer/lib/cn'

export function ChapterEditor(): JSX.Element {
  const currentChapter = useAppStore((state) => state.currentChapter)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const settings = useAppStore((state) => state.settings)
  const saveState = useAppStore((state) => state.saveState)
  const saveError = useAppStore((state) => state.saveError)
  const updateCurrentChapter = useAppStore((state) => state.updateCurrentChapter)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)

  const editor = useEditor({
    content: currentChapter?.content ?? EMPTY_DOC,
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3]
        }
      }),
      Placeholder.configure({
        placeholder: 'Write your prose here. Scene dividers stay visible while you draft.'
      }),
      CharacterCount,
      Typography,
      SceneDivider
    ],
    editorProps: {
      attributes: {
        class: 'max-w-none px-8 py-8 text-text'
      }
    },
    onUpdate: ({ editor: nextEditor }) => {
      updateCurrentChapter((chapter) => ({
        ...chapter,
        content: nextEditor.getJSON()
      }))
    }
  })

  useEffect(() => {
    if (editor && currentChapter) {
      editor.commands.setContent(currentChapter.content ?? EMPTY_DOC, false)
    }
  }, [currentChapter?.id, editor])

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
    () => currentChapter?.sceneBeats.filter((beat) => beat.completed).length ?? 0,
    [currentChapter?.sceneBeats]
  )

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
              <span>{beatSummary}/{currentChapter.sceneBeats.length} beats complete</span>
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
              {saveState === 'error' ? saveError ?? 'Save failed' : null}
            </div>
          </div>
        </div>
      </div>

      <div className="border-b border-border bg-panelAlt px-6 py-3">
        <SceneBeatBar
          beats={currentChapter.sceneBeats}
          onAddBeat={() => {
            const beatId = nanoid(10)
            const label = `Scene ${currentChapter.sceneBeats.length + 1}`
            updateCurrentChapter((chapter) => ({
              ...chapter,
              sceneBeats: [...chapter.sceneBeats, createBeat(beatId, label)]
            }))
            editor
              ?.chain()
              .focus()
              .insertContent([
                { type: 'sceneDivider', attrs: { beatId, label } },
                { type: 'paragraph' }
              ])
              .run()
          }}
          onToggleBeat={(beatId) => {
            updateCurrentChapter((chapter) => ({
              ...chapter,
              sceneBeats: chapter.sceneBeats.map((beat) =>
                beat.id === beatId ? { ...beat, completed: !beat.completed } : beat
              )
            }))
          }}
          onJumpToBeat={(beatId) => {
            const target = document.querySelector(`[data-scene-divider-id="${beatId}"]`)
            target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }}
        />
      </div>

      <div className="border-b border-border bg-panel px-6 py-3">
        <Toolbar editor={editor} onSave={() => void saveCurrentChapter()} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-bg">
        <div className={cn('mx-auto w-full', settings?.focusModeEnabled ? 'max-w-[700px]' : 'max-w-5xl')}>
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

function SceneBeatBar({
  beats,
  onAddBeat,
  onToggleBeat,
  onJumpToBeat
}: {
  beats: SceneBeat[]
  onAddBeat: () => void
  onToggleBeat: (beatId: string) => void
  onJumpToBeat: (beatId: string) => void
}): JSX.Element {
  return (
    <div className="flex items-center gap-3 overflow-x-auto">
      {beats.map((beat) => (
        <div
          key={beat.id}
          className={cn(
            'flex items-center gap-2 rounded-full border px-3 py-2 text-sm',
            beat.completed ? 'border-success/30 bg-success/10 text-success' : 'border-border bg-panel text-text'
          )}
        >
          <button
            type="button"
            className={cn(
              'h-4 w-4 rounded-full border',
              beat.completed ? 'border-success bg-success' : 'border-border'
            )}
            onClick={() => onToggleBeat(beat.id)}
          />
          <button type="button" className="whitespace-nowrap" onClick={() => onJumpToBeat(beat.id)}>
            {beat.label}
          </button>
        </div>
      ))}
      <Button variant="secondary" onClick={onAddBeat}>
        Add Beat
      </Button>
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
        active ? 'border-accent bg-accentMuted/50 text-accent' : 'border-border bg-panel text-textMuted'
      )}
      onClick={onClick}
      title={label}
    >
      {icon}
    </button>
  )
}

function createBeat(id: string, label: string): SceneBeat {
  return {
    id,
    label,
    completed: false,
    sceneDividerNodeId: id
  }
}

function localDate(): string {
  const date = new Date()
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
}
