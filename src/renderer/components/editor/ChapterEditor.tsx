import { useEffect, useMemo, useRef, useState } from 'react'
import { Extension } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { EditorState, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import Placeholder from '@tiptap/extension-placeholder'
import CharacterCount from '@tiptap/extension-character-count'
import { nanoid } from 'nanoid'
import {
  AlertTriangle,
  Bold,
  ChevronDown,
  ChevronUp,
  Heading1,
  Heading2,
  Heading3,
  History,
  Italic,
  List,
  ListOrdered,
  Maximize2,
  NotebookPen,
  Quote,
  Redo2,
  RefreshCcw,
  ScrollText,
  Search,
  Undo2,
  X
} from 'lucide-react'
import {
  EMPTY_DOC,
  reconcileSceneBeatsWithContent,
  type Chapter,
  type SceneBeat
} from '@shared/types'
import { createRichTextBaseExtensions } from '@shared/editor/rich-text-extensions'
import { formatDateLabel } from '@shared/utils'
import { Button, EmptyState, Input, Select, TextArea } from '../common/ui'
import { useAppStore, getChapterStatusLabel } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'
import { normalizeArcChapters } from '../arc-planner/ArcPlannerView'
import { ChapterHistoryModal } from './ChapterHistoryModal'
import { SceneDivider } from './extensions/SceneDivider'

interface EditorMatchRange {
  from: number
  to: number
}

interface FindHighlightMeta {
  ranges: EditorMatchRange[]
  activeIndex: number
}

const findHighlightPluginKey = new PluginKey<DecorationSet>('wtFindHighlight')

const FindHighlightExtension = Extension.create({
  name: 'wtFindHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: findHighlightPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(findHighlightPluginKey) as FindHighlightMeta | undefined
            if (meta) {
              if (meta.ranges.length === 0) {
                return DecorationSet.empty
              }
              const docSize = newState.doc.content.size
              const decorations = meta.ranges
                .filter((range) => range.from >= 0 && range.to <= docSize && range.from < range.to)
                .map((range, idx) =>
                  Decoration.inline(range.from, range.to, {
                    class: idx === meta.activeIndex ? 'wt-find-match-active' : 'wt-find-match'
                  })
                )
              return DecorationSet.create(newState.doc, decorations)
            }
            if (tr.docChanged) {
              return prev.map(tr.mapping, newState.doc)
            }
            return prev
          }
        },
        props: {
          decorations(state) {
            return findHighlightPluginKey.getState(state) ?? DecorationSet.empty
          }
        }
      })
    ]
  }
})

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
  const authoritativeContentVersion = useAppStore((state) => state.authoritativeContentVersion)
  const recentSessions = useAppStore((state) => state.recentSessions)
  const settings = useAppStore((state) => state.settings)
  const saveState = useAppStore((state) => state.saveState)
  const saveError = useAppStore((state) => state.saveError)
  const saveErrorChapterId = useAppStore((state) => state.saveErrorChapterId)
  const chapterConflict = useAppStore((state) => state.chapterConflict)
  const bookArcEntries = useAppStore((state) => state.bookArcEntries)
  const pendingInsertText = useAppStore((state) => state.pendingInsertText)
  const pendingSearchHighlight = useAppStore((state) => state.pendingSearchHighlight)
  const updateCurrentChapter = useAppStore((state) => state.updateCurrentChapter)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)
  const resolveChapterConflict = useAppStore((state) => state.resolveChapterConflict)
  const toggleFocusMode = useAppStore((state) => state.toggleFocusMode)
  const clearPendingInsert = useAppStore((state) => state.clearPendingInsert)
  const clearPendingSearchHighlight = useAppStore((state) => state.clearPendingSearchHighlight)

  const [historyOpen, setHistoryOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)
  const [editorDocVersion, setEditorDocVersion] = useState(0)
  const typewriterScroll = useAppStore((state) => state.typewriterScroll)
  const toggleTypewriterScroll = useAppStore((state) => state.toggleTypewriterScroll)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  const chapterContentKey = useMemo(
    () => JSON.stringify(currentChapter.content ?? EMPTY_DOC),
    [currentChapter.content]
  )

  const linkedArcItems = useMemo(() => {
    const links: Array<{ arcName: string; chapterTitle: string; summary: string }> = []
    for (const arc of bookArcEntries) {
      for (const plan of normalizeArcChapters(arc)) {
        if (plan.linkedChapterId === currentChapter.id) {
          links.push({
            arcName: arc.name,
            chapterTitle: plan.title,
            summary: plan.summary
          })
        }
      }
    }
    return links
  }, [bookArcEntries, currentChapter.id])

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
      CharacterCount,
      FindHighlightExtension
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

  const lastAppliedAuthVersionRef = useRef<number>(authoritativeContentVersion)
  const lastHandledInsertIdRef = useRef<number | null>(null)
  const dirtyMaxWaitTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!editor) {
      return
    }

    const authReplaced = lastAppliedAuthVersionRef.current !== authoritativeContentVersion
    if (!authReplaced && isChapterDirty) {
      return
    }

    lastAppliedAuthVersionRef.current = authoritativeContentVersion

    const nextContent = currentChapter.content ?? EMPTY_DOC
    if (!authReplaced && JSON.stringify(editor.getJSON()) === JSON.stringify(nextContent)) {
      return
    }

    // Authoritative replacements (restore, conflict load, book-wide replace, external disk refresh)
    // rebuild ProseMirror EditorState so Undo can never revert the replacement or erase prior typing.
    const nextDoc = editor.schema.nodeFromJSON(nextContent)
    const freshState = EditorState.create({
      doc: nextDoc,
      plugins: editor.state.plugins
    })
    editor.view.updateState(freshState)
    setEditorDocVersion((version) => version + 1)
  }, [authoritativeContentVersion, chapterContentKey, currentChapter.id, editor, isChapterDirty])

  useEffect(() => {
    if (!settings || !isChapterDirty || saveState === 'conflict' || saveState === 'error') {
      if (dirtyMaxWaitTimerRef.current !== null) {
        window.clearTimeout(dirtyMaxWaitTimerRef.current)
        dirtyMaxWaitTimerRef.current = null
      }
      return
    }

    // Idle debounce saves after the configured pause...
    const idleTimeout = window.setTimeout(() => {
      if (dirtyMaxWaitTimerRef.current !== null) {
        window.clearTimeout(dirtyMaxWaitTimerRef.current)
        dirtyMaxWaitTimerRef.current = null
      }
      void saveCurrentChapter()
    }, settings.autoSaveIntervalMs)

    // ...while max-wait guarantees periodic saves even during continuous uninterrupted typing.
    if (dirtyMaxWaitTimerRef.current === null) {
      const maxWaitMs = Math.max(settings.autoSaveIntervalMs * 4, 15_000)
      dirtyMaxWaitTimerRef.current = window.setTimeout(() => {
        dirtyMaxWaitTimerRef.current = null
        const latest = useAppStore.getState()
        if (
          latest.isChapterDirty &&
          latest.saveState !== 'conflict' &&
          latest.saveState !== 'error'
        ) {
          void latest.saveCurrentChapter()
        }
      }, maxWaitMs)
    }

    return () => window.clearTimeout(idleTimeout)
  }, [currentChapter, isChapterDirty, saveCurrentChapter, saveState, settings])

  useEffect(() => {
    return () => {
      if (dirtyMaxWaitTimerRef.current !== null) {
        window.clearTimeout(dirtyMaxWaitTimerRef.current)
        dirtyMaxWaitTimerRef.current = null
      }
    }
  }, [])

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

  // Cmd/Ctrl+F opens in-chapter Find & Replace.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const modifier = event.metaKey || event.ctrlKey
      if (modifier && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setFindOpen(true)
      } else if (event.key === 'Escape' && findOpen) {
        event.preventDefault()
        setFindOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [findOpen])

  // Insert plain text from Story Bible panel with smart spacing and without HTML-parsing angle brackets.
  useEffect(() => {
    if (!editor || !pendingInsertText || lastHandledInsertIdRef.current === pendingInsertText.id) {
      return
    }
    lastHandledInsertIdRef.current = pendingInsertText.id
    const textToInsert = pendingInsertText.text
    clearPendingInsert()

    const { from, to } = editor.state.selection
    const resolvedFrom = editor.state.doc.resolve(from)
    const resolvedTo = editor.state.doc.resolve(to)
    const charBefore =
      resolvedFrom.parentOffset > 0
        ? resolvedFrom.parent.textBetween(resolvedFrom.parentOffset - 1, resolvedFrom.parentOffset)
        : ''
    const charAfter =
      resolvedTo.parentOffset < resolvedTo.parent.content.size
        ? resolvedTo.parent.textBetween(resolvedTo.parentOffset, resolvedTo.parentOffset + 1)
        : ''
    const needsLeadingSpace =
      charBefore.length > 0 && !/[\s([{"'“‘—–/-]/.test(charBefore)
    const needsTrailingSpace =
      charAfter.length > 0 && !/[\s.,;:!?)\]}"'”’—–/-]/.test(charAfter)
    const insertValue = `${needsLeadingSpace ? ' ' : ''}${textToInsert}${needsTrailingSpace ? ' ' : ''}`

    editor.view.dispatch(editor.state.tr.insertText(insertValue, from, to))
    editor.view.dom.focus()
    editor.commands.focus()
  }, [editor, pendingInsertText, clearPendingInsert])

  // Highlight/jump to search match when opened from BookSearchModal.
  useEffect(() => {
    if (!editor || !pendingSearchHighlight || pendingSearchHighlight.chapterId !== currentChapter.id) {
      return
    }
    const { query, caseSensitive: highlightCaseSensitive = false } = pendingSearchHighlight
    setFindQuery(query)
    setCaseSensitive(highlightCaseSensitive)
    setFindOpen(true)
    const matches = findMatchesInEditor(editor, query, highlightCaseSensitive)
    if (matches.length > 0) {
      setActiveMatchIndex(0)
      editor.chain().focus().setTextSelection(matches[0]).scrollIntoView().run()
    }
    clearPendingSearchHighlight()
  }, [editor, pendingSearchHighlight, currentChapter.id, clearPendingSearchHighlight])

  // Optional typewriter scroll keeping the cursor centered vertically in focus/drafting mode.
  useEffect(() => {
    if (!editor || !typewriterScroll) {
      return
    }
    const handleSelection = (): void => {
      const container = scrollContainerRef.current
      if (!container) {
        return
      }
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.head)
        const rect = container.getBoundingClientRect()
        const targetTop =
          container.scrollTop + (coords.top - rect.top) - container.clientHeight * 0.45
        container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' })
      } catch {
        // Ignore transient view coord errors.
      }
    }
    editor.on('selectionUpdate', handleSelection)
    return () => {
      editor.off('selectionUpdate', handleSelection)
    }
  }, [editor, typewriterScroll])

  const matches = useMemo(() => {
    if (!editor || !findOpen || !findQuery.trim()) {
      return []
    }
    return findMatchesInEditor(editor, findQuery, caseSensitive)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, findOpen, findQuery, caseSensitive, chapterContentKey, editorDocVersion])

  // Render visible inline decorations for all matches + active match even while the Find input has focus.
  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      return
    }
    const clampedIndex =
      matches.length === 0 ? -1 : Math.min(Math.max(0, activeMatchIndex), matches.length - 1)
    const tr = editor.state.tr
      .setMeta(findHighlightPluginKey, {
        ranges: findOpen ? matches : [],
        activeIndex: clampedIndex
      } satisfies FindHighlightMeta)
      .setMeta('addToHistory', false)
    editor.view.dispatch(tr)
  }, [editor, findOpen, matches, activeMatchIndex, editorDocVersion])

  const jumpToMatch = (nextIndex: number): void => {
    if (!editor || !findQuery.trim()) {
      return
    }
    const liveMatches = findMatchesInEditor(editor, findQuery, caseSensitive)
    if (liveMatches.length === 0) {
      return
    }
    const wrapped = ((nextIndex % liveMatches.length) + liveMatches.length) % liveMatches.length
    setActiveMatchIndex(wrapped)
    const range = liveMatches[wrapped]
    editor.chain().focus().setTextSelection(range).scrollIntoView().run()
  }

  const replaceCurrentMatch = (): void => {
    if (!editor || !findQuery.trim()) {
      return
    }
    const liveMatches = findMatchesInEditor(editor, findQuery, caseSensitive)
    if (liveMatches.length === 0) {
      return
    }
    const idx = Math.min(activeMatchIndex, liveMatches.length - 1)
    const range = liveMatches[idx]
    const docSize = editor.state.doc.content.size
    if (range.from < 0 || range.to > docSize || range.from >= range.to) {
      return
    }
    editor.view.dispatch(editor.state.tr.insertText(replaceText, range.from, range.to))
    editor.commands.focus()
  }

  const replaceAllMatches = (): void => {
    if (!editor || !findQuery.trim()) {
      return
    }
    const liveMatches = findMatchesInEditor(editor, findQuery, caseSensitive)
    if (liveMatches.length === 0) {
      return
    }
    const { tr } = editor.state
    const docSize = editor.state.doc.content.size
    // Apply from end to start so earlier positions remain valid.
    for (let i = liveMatches.length - 1; i >= 0; i -= 1) {
      const range = liveMatches[i]
      if (range.from >= 0 && range.to <= docSize && range.from < range.to) {
        tr.insertText(replaceText, range.from, range.to)
      }
    }
    editor.view.dispatch(tr)
  }

  const todayKey = localDate()
  const todayWords =
    recentSessions.find((session) => session.date === todayKey)?.wordsWritten ?? 0
  const dailyGoal = Math.max(1, settings?.dailyWordCountGoal ?? 1000)
  const dailyGoalPct = Math.min(100, Math.round((todayWords / dailyGoal) * 100))
  const recentEntries = recentSessions.slice(0, 5)
  const characterCount = editor?.storage.characterCount?.characters() ?? 0
  const readingMinutes = Math.max(1, Math.ceil(currentChapter.wordCount / 250))
  const chapterGoal = currentChapter.wordCountGoal
  const chapterGoalPct =
    chapterGoal && chapterGoal > 0
      ? Math.min(100, Math.round((currentChapter.wordCount / chapterGoal) * 100))
      : undefined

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

  const focusMode = Boolean(settings?.focusModeEnabled)
  const showErrorForCurrentChapter =
    saveState === 'error' && (!saveErrorChapterId || saveErrorChapterId === currentChapter.id)

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!focusMode ? (
        <div className="border-b border-border bg-panel px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-[200px] flex-1">
              <Input
                aria-label="Chapter title"
                value={currentChapter.title}
                onChange={(event) => updateCurrentChapter({ title: event.target.value })}
                className="border-none bg-transparent px-0 py-0.5 text-xl font-semibold focus:border-none"
              />
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-textMuted">
                <span>{currentChapter.wordCount.toLocaleString()} words</span>
                {chapterGoal && chapterGoalPct !== undefined ? (
                  <span>
                    Target: {chapterGoal.toLocaleString()} ({chapterGoalPct}%)
                  </span>
                ) : null}
                <span>{characterCount.toLocaleString()} chars</span>
                <span>~{readingMinutes} min read</span>
                <span>{beatProgressLabel}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="secondary"
                type="button"
                className="h-8 px-2.5 text-xs"
                onClick={handleAddBeat}
                disabled={!editor}
              >
                Add Beat
              </Button>
              <Button
                variant={notesOpen || linkedArcItems.length > 0 ? 'secondary' : 'ghost'}
                type="button"
                className="h-8 px-2.5 text-xs"
                onClick={() => setNotesOpen((current) => !current)}
              >
                <NotebookPen className="mr-1.5 h-3.5 w-3.5" />
                Notes &amp; Arc{linkedArcItems.length > 0 ? ` (${linkedArcItems.length})` : ''}
              </Button>
              <Button
                variant={findOpen ? 'primary' : 'secondary'}
                type="button"
                aria-label="Find and replace in chapter"
                className="h-8 px-2.5"
                onClick={() => setFindOpen((current) => !current)}
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="secondary"
                type="button"
                className="h-8 px-2.5 text-xs"
                onClick={() => setHistoryOpen(true)}
              >
                <History className="mr-1.5 h-3.5 w-3.5" />
                History
              </Button>
              <Button
                variant="secondary"
                type="button"
                className="h-8 px-2.5 text-xs"
                title="Focus Mode (Ctrl/Cmd+Shift+M or F11)"
                onClick={() => void toggleFocusMode()}
              >
                <Maximize2 className="mr-1.5 h-3.5 w-3.5" />
                Focus
              </Button>
              <Select
                aria-label="Chapter status"
                className="h-8 w-auto min-w-[116px] py-1 text-xs"
                value={currentChapter.status}
                onChange={(event) =>
                  updateCurrentChapter({
                    status: event.target.value as typeof currentChapter.status
                  })
                }
              >
                <option value="planned">Planned</option>
                <option value="scenes">Scene Beats</option>
                <option value="written">Written</option>
                <option value="revised">Revised</option>
              </Select>
              <div className="flex min-w-[92px] items-center justify-end gap-1.5 text-right text-xs">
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
      ) : null}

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
              <Button type="button" onClick={() => void resolveChapterConflict('keep-mine')}>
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

      {!focusMode && notesOpen ? (
        <div className="border-b border-border bg-panelAlt px-5 py-3.5">
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="chapter-notes-input"
                  className="text-xs font-semibold uppercase tracking-[0.16em] text-textMuted"
                >
                  Chapter Notes
                </label>
                <div className="flex items-center gap-2 text-xs text-textMuted">
                  <label htmlFor="chapter-word-goal" className="whitespace-nowrap">
                    Word target:
                  </label>
                  <Input
                    id="chapter-word-goal"
                    type="number"
                    min={0}
                    step={50}
                    placeholder="e.g. 2500"
                    value={currentChapter.wordCountGoal ?? ''}
                    onChange={(event) => {
                      const raw = event.target.value
                      const parsed = raw ? Math.max(0, Number(raw)) : undefined
                      updateCurrentChapter({
                        wordCountGoal: parsed && Number.isFinite(parsed) ? parsed : undefined
                      })
                    }}
                    className="h-7 w-24 px-2 text-xs"
                  />
                </div>
              </div>
              <TextArea
                id="chapter-notes-input"
                rows={3}
                value={currentChapter.notes ?? ''}
                onChange={(event) => updateCurrentChapter({ notes: event.target.value })}
                placeholder="Scene reminders, continuity checks, pacing notes..."
              />
            </div>

            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-textMuted">
                <ScrollText className="h-3.5 w-3.5" />
                Linked Arc Plans
              </div>
              {linkedArcItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-panel px-4 py-4 text-xs text-textMuted">
                  This chapter is not linked to an Arc Planner slot yet. Link it from Arc Planner to
                  see your chapter outline right beside your prose.
                </div>
              ) : (
                <div className="space-y-2">
                  {linkedArcItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-border bg-panel px-4 py-3 text-sm"
                    >
                      <div className="text-xs font-semibold uppercase tracking-wide text-accent">
                        {item.arcName} — {item.chapterTitle}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-xs text-textMuted">
                        {item.summary || 'No summary written in Arc Planner.'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {findOpen ? (
        <div data-find-bar="true" className="border-b border-border bg-panelAlt px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              autoFocus
              aria-label="Find in chapter"
              value={findQuery}
              onChange={(event) => {
                setFindQuery(event.target.value)
                setActiveMatchIndex(0)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  jumpToMatch(event.shiftKey ? activeMatchIndex - 1 : activeMatchIndex + 1)
                }
              }}
              placeholder="Find in chapter..."
              className="w-56"
            />
            <Input
              aria-label="Replace in chapter"
              value={replaceText}
              onChange={(event) => setReplaceText(event.target.value)}
              placeholder="Replace with..."
              className="w-48"
            />
            <label className="flex cursor-pointer items-center gap-1.5 px-2 text-xs text-textMuted">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(event) => setCaseSensitive(event.target.checked)}
              />
              Match case
            </label>
            <span className="min-w-[70px] text-xs text-textMuted">
              {matches.length === 0
                ? '0 matches'
                : `${Math.min(activeMatchIndex + 1, matches.length)} / ${matches.length}`}
            </span>
            <Button
              variant="secondary"
              type="button"
              aria-label="Previous match"
              className="h-8 px-2"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIndex - 1)}
            >
              <ChevronUp className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              type="button"
              aria-label="Next match"
              className="h-8 px-2"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIndex + 1)}
            >
              <ChevronDown className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              type="button"
              className="h-8 px-2.5 text-xs"
              disabled={matches.length === 0}
              onClick={replaceCurrentMatch}
            >
              Replace
            </Button>
            <Button
              variant="secondary"
              type="button"
              className="h-8 px-2.5 text-xs"
              disabled={matches.length === 0}
              onClick={replaceAllMatches}
            >
              Replace All
            </Button>
            <Button
              variant="ghost"
              type="button"
              aria-label="Close find bar"
              className="ml-auto h-8 px-2"
              onClick={() => setFindOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}

      {!focusMode ? (
        <div className="border-b border-border bg-panel px-5 py-2">
          <Toolbar
            editor={editor}
            typewriterScroll={typewriterScroll}
            onToggleTypewriter={toggleTypewriterScroll}
            onSave={() => void saveCurrentChapter()}
          />
        </div>
      ) : null}

      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto bg-bg">
        <div
          className={cn(
            'mx-auto w-full',
            focusMode ? 'max-w-[700px] py-12' : 'max-w-5xl'
          )}
        >
          {focusMode ? (
            <div className="px-8 pb-2 text-2xl font-semibold text-text">{currentChapter.title}</div>
          ) : null}
          <EditorContent editor={editor} />
        </div>
      </div>

      {!focusMode ? (
        <div className="border-t border-border bg-panelAlt px-5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-textMuted">
              <div className="flex items-center gap-2">
                <span>
                  Daily goal: {todayWords.toLocaleString()} / {dailyGoal.toLocaleString()} (
                  {dailyGoalPct}%)
                </span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-panel">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{ width: `${dailyGoalPct}%` }}
                  />
                </div>
              </div>
              <span>Status: {getChapterStatusLabel(currentChapter.status)}</span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs text-textMuted">
              {recentEntries.map((entry) => (
                <span key={entry.date} className="whitespace-nowrap rounded-full border border-border px-2.5 py-0.5">
                  {formatDateLabel(entry.date)}: {entry.wordsWritten}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <ChapterHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </div>
  )
}

function findMatchesInEditor(
  editor: NonNullable<ReturnType<typeof useEditor>>,
  query: string,
  caseSensitive: boolean
): EditorMatchRange[] {
  const results: EditorMatchRange[] = []
  if (!query) {
    return results
  }

  // Match directly against original blockText with Unicode-aware RegExp so case-folding expansions
  // (e.g. Turkish "İ" -> "i\u0307") never shift character offsets out of sync with posMap.
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(escaped, caseSensitive ? 'gu' : 'giu')

  // Search across contiguous text runs inside each textblock so matches spanning bold/italic marks are found.
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return true
    }

    let blockText = ''
    const posMap: number[] = []
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        const childStart = pos + 1 + offset
        for (let i = 0; i < child.text.length; i += 1) {
          posMap.push(childStart + i)
        }
        blockText += child.text
      } else {
        // Non-text inline leaf breaks contiguous text matching.
        posMap.push(-1)
        blockText += '\0'
      }
    })

    regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(blockText)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1
        continue
      }
      const from = posMap[match.index]
      const lastPos = posMap[match.index + match[0].length - 1]
      if (from >= 0 && lastPos >= 0) {
        results.push({ from, to: lastPos + 1 })
      }
    }

    return false
  })

  return results
}

function Toolbar({
  editor,
  typewriterScroll,
  onToggleTypewriter,
  onSave
}: {
  editor: ReturnType<typeof useEditor>
  typewriterScroll: boolean
  onToggleTypewriter: () => void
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

  const preventFocusLoss = (event: React.MouseEvent): void => {
    event.preventDefault()
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ToolbarButton
        label="Bold"
        active={editor?.isActive('bold') ?? false}
        onClick={() => editor?.chain().focus().toggleBold().run()}
        icon={<Bold className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Italic"
        active={editor?.isActive('italic') ?? false}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
        icon={<Italic className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Heading 1"
        active={editor?.isActive('heading', { level: 1 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
        icon={<Heading1 className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Heading 2"
        active={editor?.isActive('heading', { level: 2 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        icon={<Heading2 className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Heading 3"
        active={editor?.isActive('heading', { level: 3 }) ?? false}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
        icon={<Heading3 className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Bullet list"
        active={editor?.isActive('bulletList') ?? false}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}
        icon={<List className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Numbered list"
        active={editor?.isActive('orderedList') ?? false}
        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        icon={<ListOrdered className="h-3.5 w-3.5" />}
      />
      <ToolbarButton
        label="Blockquote"
        active={editor?.isActive('blockquote') ?? false}
        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
        icon={<Quote className="h-3.5 w-3.5" />}
      />
      <Button
        variant="secondary"
        type="button"
        className="h-8 px-2.5 text-xs"
        onMouseDown={preventFocusLoss}
        onClick={() =>
          editor?.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run()
        }
      >
        Table
      </Button>
      <Button
        variant="secondary"
        type="button"
        className="h-8 px-2.5 text-xs"
        onMouseDown={preventFocusLoss}
        onClick={() => insertSystemBox(editor)}
      >
        System Box
      </Button>
      {tableActive ? (
        <>
          <div className="mx-1 h-6 w-px bg-border" />
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().addRowBefore().run()}
          >
            + Row Above
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().addRowAfter().run()}
          >
            + Row Below
          </Button>
          <Button
            variant="ghost"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().deleteRow().run()}
          >
            Delete Row
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().addColumnBefore().run()}
          >
            + Col Left
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().addColumnAfter().run()}
          >
            + Col Right
          </Button>
          <Button
            variant="ghost"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().deleteColumn().run()}
          >
            Delete Col
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().mergeOrSplit().run()}
          >
            Merge/Split
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().toggleHeaderRow().run()}
          >
            Header Row
          </Button>
          <Button
            variant="secondary"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().toggleHeaderColumn().run()}
          >
            Header Col
          </Button>
          <label className="flex h-8 items-center gap-1.5 rounded-xl border border-border bg-panel px-2.5 text-xs text-textMuted">
            Fill
            <input
              type="color"
              value={currentFillColor}
              className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              onChange={(event) =>
                setCurrentCellStyle(editor, 'background-color', event.target.value)
              }
            />
          </label>
          <label className="flex h-8 items-center gap-1.5 rounded-xl border border-border bg-panel px-2.5 text-xs text-textMuted">
            Border
            <input
              type="color"
              value={currentBorderColor}
              className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              onChange={(event) => setCurrentCellStyle(editor, 'border-color', event.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => setCurrentCellStyle(editor, 'background-color', undefined)}
          >
            Clear Fill
          </Button>
          <Button
            variant="ghost"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => setCurrentCellStyle(editor, 'border-color', undefined)}
          >
            Clear Border
          </Button>
          <Select
            aria-label="Cell text alignment"
            value={currentTextAlign}
            className="h-8 w-auto min-w-[106px] py-1 text-xs"
            onChange={(event) => setCurrentCellStyle(editor, 'text-align', event.target.value)}
          >
            <option value="left">Align Left</option>
            <option value="center">Align Center</option>
            <option value="right">Align Right</option>
          </Select>
          <Button
            variant="ghost"
            type="button"
            className="h-8 px-2 text-xs"
            onMouseDown={preventFocusLoss}
            onClick={() => editor?.chain().focus().deleteTable().run()}
          >
            Delete Table
          </Button>
        </>
      ) : null}
      <div className="inline-flex items-center gap-1">
        <ToolbarButton
          label="Undo"
          active={false}
          onClick={() => editor?.chain().focus().undo().run()}
          icon={<Undo2 className="h-3.5 w-3.5" />}
        />
        <ToolbarButton
          label="Redo"
          active={false}
          onClick={() => editor?.chain().focus().redo().run()}
          icon={<Redo2 className="h-3.5 w-3.5" />}
        />
      </div>
      <Button
        variant={typewriterScroll ? 'primary' : 'ghost'}
        type="button"
        className="h-8 px-2.5 text-xs"
        onMouseDown={preventFocusLoss}
        onClick={onToggleTypewriter}
        title="Keep active line centered vertically"
      >
        Typewriter
      </Button>
      <div className="ml-auto">
        <Button
          variant="secondary"
          type="button"
          className="h-8 px-3 text-xs"
          onMouseDown={preventFocusLoss}
          onClick={onSave}
        >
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
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg border text-sm transition',
        active
          ? 'border-accent bg-accentMuted/50 text-accent'
          : 'border-border bg-panel text-textMuted hover:text-text'
      )}
      onMouseDown={(event) => event.preventDefault()}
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
  if (!editor) {
    return
  }

  const placeholderMessage = 'Write the system message here.'
  const insertionStart = editor.state.selection.from

  editor
    .chain()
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
                        text: placeholderMessage,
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

  // Select the placeholder message inside the new System Box so the writer can type immediately inside it.
  let targetRange: { from: number; to: number } | undefined
  editor.state.doc.descendants((node, pos) => {
    if (targetRange) {
      return false
    }
    if (node.isText && node.text === placeholderMessage && pos >= Math.max(0, insertionStart - 2)) {
      targetRange = { from: pos, to: pos + node.text.length }
      return false
    }
    return true
  })

  if (targetRange) {
    editor.chain().focus().setTextSelection(targetRange).scrollIntoView().run()
  }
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
