import { create } from 'zustand'
import type {
  AppSettings,
  BibleCategory,
  BibleEntry,
  BibleScope,
  Book,
  BootstrapPayload,
  Chapter,
  ChapterSaveConflict,
  ChapterSnapshotSummary,
  ChapterStatus,
  ChapterSummary,
  Series,
  WorkspaceHealthIssue,
  WorkspaceSnapshot,
  WordCountSession
} from '@shared/types'
import { STATUS_LABELS } from '@shared/types'
import { calculateWordCount, reconcileSceneBeatsWithContent } from '@shared/utils'

type ChapterUpdater = Partial<Chapter> | ((chapter: Chapter) => Chapter)

let activeChapterSavePromise: Promise<boolean> | null = null
let openChapterRequestSeq = 0
let workspaceMutationVersion = 0
let chapterRestoreSeq = 0
let loadWorkspaceRequestSeq = 0
let chapterEditGeneration = 0
let closeFlushActive = false
let localFocusModeOverride: boolean | undefined
let localRightPanelOverride: boolean | undefined

export function getChapterEditGeneration(): number {
  return chapterEditGeneration
}

export function setCloseFlushActive(active: boolean): void {
  closeFlushActive = active
}

export type CenterView =
  | { type: 'dashboard' }
  | { type: 'chapter'; chapterId: string }
  | { type: 'arc-planner'; bookId: string }
  | { type: 'settings' }

export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict'

interface AppState {
  bootstrapping: boolean
  loadingWorkspace: boolean
  setupCompleted: boolean
  workspaceMissing: boolean
  missingStoragePath?: string
  bootstrapPayload?: BootstrapPayload
  settings?: AppSettings
  series: Series[]
  books: Book[]
  chapters: ChapterSummary[]
  currentChapter?: Chapter
  loadedDiskContentHash?: string
  authoritativeContentVersion: number
  lastOpenedChapterId?: string
  selectedSeriesId?: string
  selectedBookId?: string
  centerView: CenterView
  bibleEntries: BibleEntry[]
  allBibleEntries: BibleEntry[]
  bookArcEntries: BibleEntry[]
  bibleScope: BibleScope
  bibleCategoryId?: string
  bibleSearchQuery: string
  bibleFormEntry?: BibleEntry | null
  bibleFormOpen: boolean
  bibleDetailEntry?: BibleEntry | null
  searchModalOpen: boolean
  exportModalOpen: boolean
  leftSidebarOpen: boolean
  compactBibleDrawerOpen: boolean
  typewriterScroll: boolean
  pendingInsertText?: { id: number; text: string }
  pendingSearchHighlight?: { chapterId: string; query: string; caseSensitive?: boolean }
  recentSessions: WordCountSession[]
  saveState: SaveState
  saveError?: string
  saveErrorChapterId?: string
  saveWarning?: string
  chapterConflict?: ChapterSaveConflict
  chapterSnapshots: ChapterSnapshotSummary[]
  loadingSnapshots: boolean
  isChapterDirty: boolean
  error?: string
  workspaceWarnings: WorkspaceHealthIssue[]
  bootstrapApp: () => Promise<void>
  loadWorkspace: () => Promise<void>
  completeSetup: (input: { storagePath: string; manualStoragePath?: boolean }) => Promise<void>
  relocateWorkspace: (storagePath: string) => Promise<void>
  createSeries: (name: string) => Promise<void>
  updateSeriesMeta: (seriesId: string, patch: Partial<Pick<Series, 'name' | 'description'>>) => Promise<void>
  createBook: (title: string) => Promise<void>
  updateBookMeta: (
    bookId: string,
    patch: Partial<Pick<Book, 'title' | 'subtitle' | 'description' | 'wordCountGoal'>>
  ) => Promise<void>
  createChapter: (title: string) => Promise<ChapterSummary | undefined>
  deleteChapter: (chapterId: string) => Promise<void>
  reorderBookChapters: (chapterOrder: string[]) => Promise<void>
  selectSeries: (seriesId: string) => Promise<void>
  selectBook: (bookId: string) => Promise<void>
  openChapter: (
    chapterId: string,
    highlight?: string | { query: string; caseSensitive?: boolean }
  ) => Promise<void>
  openAdjacentChapter: (direction: 'prev' | 'next') => Promise<void>
  setCenterView: (view: CenterView) => void
  updateCurrentChapter: (updater: ChapterUpdater) => void
  saveCurrentChapter: (options?: {
    force?: boolean
    skipRemoteExport?: boolean
    expectedRevision?: number
    expectedUpdatedAt?: string
    expectedContentHash?: string
  }) => Promise<boolean>
  resolveChapterConflict: (resolution: 'keep-mine' | 'use-disk') => Promise<void>
  loadChapterHistory: (chapterId?: string) => Promise<void>
  createChapterCheckpoint: (label?: string) => Promise<void>
  restoreChapterSnapshot: (snapshotId: string) => Promise<void>
  setChapterStatus: (chapterId: string, status: ChapterStatus) => Promise<void>
  loadBibleEntries: (scope?: BibleScope) => Promise<void>
  loadAllRelevantBibleEntries: () => Promise<void>
  loadBookArcs: (bookId?: string) => Promise<void>
  saveArcEntry: (entry: BibleEntry) => Promise<BibleEntry | undefined>
  deleteArcEntry: (entryId: string, bookId: string) => Promise<void>
  setBibleScope: (scope: BibleScope) => Promise<void>
  setBibleCategoryId: (categoryId?: string) => void
  setBibleSearchQuery: (query: string) => void
  openBibleForm: (entry?: BibleEntry | null) => void
  closeBibleForm: () => void
  openBibleDetail: (entry: BibleEntry | null) => void
  saveBibleEntry: (entry: BibleEntry) => Promise<void>
  deleteBibleEntry: (entryId: string) => Promise<void>
  setSearchModalOpen: (open: boolean) => void
  setExportModalOpen: (open: boolean) => void
  requestInsertIntoEditor: (text: string) => void
  clearPendingInsert: () => void
  clearPendingSearchHighlight: () => void
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  toggleLeftSidebar: () => void
  setCompactBibleDrawerOpen: (open: boolean) => void
  toggleTypewriterScroll: () => void
  toggleBiblePanel: () => Promise<void>
  toggleFocusMode: () => Promise<void>
  rerunSetup: () => Promise<void>
  dismissError: () => void
  dismissSaveWarning: () => void
  dismissWorkspaceWarnings: () => void
}

const defaultCenterView: CenterView = { type: 'dashboard' }

export const useAppStore = create<AppState>((set, get) => ({
  bootstrapping: true,
  loadingWorkspace: false,
  setupCompleted: false,
  workspaceMissing: false,
  series: [],
  books: [],
  chapters: [],
  authoritativeContentVersion: 0,
  centerView: defaultCenterView,
  bibleEntries: [],
  allBibleEntries: [],
  bookArcEntries: [],
  bibleScope: 'series',
  bibleSearchQuery: '',
  bibleFormEntry: null,
  bibleFormOpen: false,
  bibleDetailEntry: null,
  searchModalOpen: false,
  exportModalOpen: false,
  leftSidebarOpen: true,
  compactBibleDrawerOpen: false,
  typewriterScroll: false,
  recentSessions: [],
  saveState: 'idle',
  chapterSnapshots: [],
  loadingSnapshots: false,
  isChapterDirty: false,
  workspaceWarnings: [],

  bootstrapApp: async () => {
    set({ bootstrapping: true, error: undefined })

    try {
      const bootstrapPayload = await window.api.workspace.bootstrap()
      set({
        bootstrapPayload,
        settings: bootstrapPayload.settings,
        setupCompleted: bootstrapPayload.setupCompleted,
        workspaceMissing: Boolean(bootstrapPayload.workspaceMissing),
        missingStoragePath: bootstrapPayload.missingStoragePath
      })

      if (
        bootstrapPayload.setupCompleted &&
        bootstrapPayload.settings &&
        !bootstrapPayload.workspaceMissing
      ) {
        await get().loadWorkspace()
      } else {
        set({ bootstrapping: false })
      }
    } catch (error) {
      set({
        bootstrapping: false,
        error: error instanceof Error ? error.message : 'Failed to bootstrap app'
      })
    }
  },

  loadWorkspace: async () => {
    const mutationVersionAtStart = workspaceMutationVersion
    const requestSeq = ++loadWorkspaceRequestSeq
    set({ loadingWorkspace: true })

    try {
      const snapshot = await window.api.workspace.load()
      if (requestSeq !== loadWorkspaceRequestSeq) {
        return
      }
      hydrateWorkspaceState(set, get, snapshot)
      const activeChapter = get().currentChapter

      if (activeChapter) {
        const refreshedSummary = snapshot.chapters.find(
          (chapter) => chapter.id === activeChapter.id
        )

        if (refreshedSummary) {
          const isExternalUpdate =
            refreshedSummary.updatedAt !== activeChapter.updatedAt ||
            (refreshedSummary.revision ?? 0) !== (activeChapter.revision ?? 0) ||
            (Boolean(refreshedSummary.contentHash) &&
              refreshedSummary.contentHash !== get().loadedDiskContentHash)

          if (isExternalUpdate && !get().isChapterDirty && get().saveState !== 'saving') {
            const chapterIdBeforeFetch = activeChapter.id
            const editGenBeforeFetch = chapterEditGeneration
            const refreshedChapter = await window.api.chapters.get({
              seriesId: refreshedSummary.seriesId,
              bookId: refreshedSummary.bookId,
              chapterId: refreshedSummary.id
            })

            // Re-check dirty/active/edit-generation state AFTER the async IPC resolves so we never clobber typing.
            const latest = get()
            if (
              latest.currentChapter?.id === chapterIdBeforeFetch &&
              !latest.isChapterDirty &&
              latest.saveState !== 'saving' &&
              chapterEditGeneration === editGenBeforeFetch
            ) {
              set((state) => ({
                currentChapter: refreshedChapter,
                loadedDiskContentHash: refreshedChapter.contentHash,
                authoritativeContentVersion: state.authoritativeContentVersion + 1
              }))
            }
          }
        } else if (
          !get().isChapterDirty &&
          workspaceMutationVersion === mutationVersionAtStart
        ) {
          // Only evict the active chapter if no local create/open mutation happened while this poll was in flight.
          set((state) => ({
            currentChapter: undefined,
            centerView:
              state.centerView.type === 'chapter' ? { type: 'dashboard' } : state.centerView
          }))
        }
      }

      const { selectedSeriesId, selectedBookId } = get()

      if (selectedSeriesId) {
        await get().loadBibleEntries(get().bibleScope)
        await get().loadAllRelevantBibleEntries()
      } else if (selectedBookId) {
        await get().loadBibleEntries('book')
      }

      if (selectedBookId) {
        await get().loadBookArcs(selectedBookId)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load workspace'
      if (message.startsWith('WORKSPACE_MISSING:')) {
        const missingPath = message.slice('WORKSPACE_MISSING:'.length)
        set({
          workspaceMissing: true,
          missingStoragePath: missingPath || get().settings?.storagePath,
          error: undefined
        })
      } else {
        set({ error: message })
      }
    } finally {
      if (requestSeq === loadWorkspaceRequestSeq) {
        set({ bootstrapping: false, loadingWorkspace: false })
      }
    }
  },

  completeSetup: async (input) => {
    set({ error: undefined })

    try {
      const snapshot = await window.api.workspace.initialize(input)
      hydrateWorkspaceState(set, get, snapshot)
      set({
        setupCompleted: true,
        workspaceMissing: false,
        missingStoragePath: undefined,
        bootstrapping: false
      })
      await get().loadBibleEntries('series')
      await get().loadAllRelevantBibleEntries()
      const firstBookId = get().selectedBookId
      if (firstBookId) {
        await get().loadBookArcs(firstBookId)
      }
    } catch (error) {
      set({
        bootstrapping: false,
        error: formatFriendlyStorageError(error, 'Could not create the workspace at that location.')
      })
      throw error
    }
  },

  relocateWorkspace: async (storagePath) => {
    set({ error: undefined })
    try {
      const snapshot = await window.api.workspace.relocate({
        storagePath,
        manualStoragePath: true
      })
      hydrateWorkspaceState(set, get, snapshot)
      set({
        setupCompleted: true,
        workspaceMissing: false,
        missingStoragePath: undefined,
        currentChapter: undefined,
        centerView: { type: 'dashboard' }
      })
      await get().loadBibleEntries('series')
      await get().loadAllRelevantBibleEntries()
      const firstBookId = get().selectedBookId
      if (firstBookId) {
        await get().loadBookArcs(firstBookId)
      }
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to relocate workspace'
      })
    }
  },

  createSeries: async (name) => {
    try {
      const saved = await get().saveCurrentChapter()
      if (!saved) {
        return
      }
      workspaceMutationVersion += 1
      const series = await window.api.series.create(name)
      set((state) => ({
        series: [...state.series, series].sort((left, right) => left.name.localeCompare(right.name)),
        selectedSeriesId: series.id,
        selectedBookId: undefined,
        currentChapter: undefined,
        lastOpenedChapterId: undefined,
        bookArcEntries: [],
        centerView: { type: 'dashboard' }
      }))
      await get().loadBibleEntries('series')
      await get().loadAllRelevantBibleEntries()
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to create series' })
    }
  },

  updateSeriesMeta: async (seriesId, patch) => {
    const existing = get().series.find((item) => item.id === seriesId)
    if (!existing) {
      return
    }
    try {
      workspaceMutationVersion += 1
      const updated = await window.api.series.update({ ...existing, ...patch })
      set((state) => ({
        series: state.series
          .map((item) => (item.id === updated.id ? updated : item))
          .sort((left, right) => left.name.localeCompare(right.name))
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update series' })
    }
  },

  createBook: async (title) => {
    const selectedSeriesId = get().selectedSeriesId
    if (!selectedSeriesId) {
      return
    }

    try {
      const saved = await get().saveCurrentChapter()
      if (!saved) {
        return
      }
      workspaceMutationVersion += 1
      const book = await window.api.books.create({
        seriesId: selectedSeriesId,
        title
      })
      set((state) => ({
        series: state.series.map((s) =>
          s.id === selectedSeriesId && !s.bookOrder.includes(book.id)
            ? { ...s, bookOrder: [...s.bookOrder, book.id] }
            : s
        ),
        books: [...state.books, book],
        selectedBookId: book.id,
        currentChapter: undefined,
        lastOpenedChapterId: undefined,
        bookArcEntries: [],
        centerView: { type: 'dashboard' }
      }))
      await get().loadBibleEntries(get().bibleScope)
      await get().loadAllRelevantBibleEntries()
      await get().loadBookArcs(book.id)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to create book' })
    }
  },

  updateBookMeta: async (bookId, patch) => {
    const existing = get().books.find((item) => item.id === bookId)
    if (!existing) {
      return
    }
    try {
      workspaceMutationVersion += 1
      const updated = await window.api.books.update({ ...existing, ...patch })
      set((state) => ({
        books: state.books.map((item) => (item.id === updated.id ? updated : item))
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update book' })
    }
  },

  createChapter: async (title) => {
    const { selectedSeriesId, selectedBookId } = get()
    if (!selectedSeriesId || !selectedBookId) {
      return undefined
    }

    try {
      const saved = await get().saveCurrentChapter()
      if (!saved) {
        return undefined
      }

      workspaceMutationVersion += 1
      const chapter = await window.api.chapters.create({
        seriesId: selectedSeriesId,
        bookId: selectedBookId,
        title
      })
      set((state) => ({
        chapters: [...state.chapters, chapter],
        books: state.books.map((book) =>
          book.id === selectedBookId && !book.chapterOrder.includes(chapter.id)
            ? { ...book, chapterOrder: [...book.chapterOrder, chapter.id] }
            : book
        )
      }))
      await get().openChapter(chapter.id)
      return chapter
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to create chapter' })
      return undefined
    }
  },

  deleteChapter: async (chapterId) => {
    const summary = get().chapters.find((entry) => entry.id === chapterId)
    if (!summary) {
      return
    }

    const deletingActive = get().currentChapter?.id === chapterId
    if (deletingActive) {
      chapterRestoreSeq += 1
      while (activeChapterSavePromise) {
        await activeChapterSavePromise
      }
    }

    const liveState = get()
    const unsavedCurrentChapter =
      deletingActive && liveState.currentChapter && liveState.isChapterDirty
        ? cloneChapterForSave(liveState.currentChapter)
        : undefined

    try {
      workspaceMutationVersion += 1
      await window.api.chapters.delete({
        seriesId: summary.seriesId,
        bookId: summary.bookId,
        chapterId: summary.id,
        unsavedCurrentChapter
      })
      set((state) => {
        const isCurrent = state.currentChapter?.id === chapterId
        return {
          chapters: state.chapters.filter((entry) => entry.id !== chapterId),
          books: state.books.map((book) =>
            book.id === summary.bookId
              ? { ...book, chapterOrder: book.chapterOrder.filter((id) => id !== chapterId) }
              : book
          ),
          currentChapter: isCurrent ? undefined : state.currentChapter,
          lastOpenedChapterId:
            state.lastOpenedChapterId === chapterId ? undefined : state.lastOpenedChapterId,
          centerView:
            state.centerView.type === 'chapter' && state.centerView.chapterId === chapterId
              ? { type: 'dashboard' }
              : state.centerView,
          isChapterDirty: isCurrent ? false : state.isChapterDirty,
          saveState: isCurrent ? 'idle' : state.saveState,
          saveError: isCurrent ? undefined : state.saveError,
          saveErrorChapterId: isCurrent ? undefined : state.saveErrorChapterId,
          chapterConflict: isCurrent ? undefined : state.chapterConflict
        }
      })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to delete chapter' })
    }
  },

  reorderBookChapters: async (chapterOrder) => {
    const { selectedSeriesId, selectedBookId } = get()
    if (!selectedSeriesId || !selectedBookId) {
      return
    }

    try {
      workspaceMutationVersion += 1
      const reordered = await window.api.chapters.reorder({
        seriesId: selectedSeriesId,
        bookId: selectedBookId,
        chapterOrder
      })
      set((state) => ({
        chapters: [
          ...state.chapters.filter((chapter) => chapter.bookId !== selectedBookId),
          ...reordered
        ],
        books: state.books.map((book) =>
          book.id === selectedBookId ? { ...book, chapterOrder } : book
        )
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to reorder chapters' })
    }
  },

  selectSeries: async (seriesId) => {
    const saved = await get().saveCurrentChapter()
    if (!saved) {
      return
    }

    const firstBook = get().books.find((book) => book.seriesId === seriesId)

    set({
      selectedSeriesId: seriesId,
      selectedBookId: firstBook?.id,
      currentChapter: undefined,
      lastOpenedChapterId: undefined,
      chapterSnapshots: [],
      chapterConflict: undefined,
      isChapterDirty: false,
      saveState: 'idle',
      saveError: undefined,
      saveErrorChapterId: undefined,
      centerView: { type: 'dashboard' }
    })
    await get().loadBibleEntries(get().bibleScope)
    await get().loadAllRelevantBibleEntries()
    if (firstBook) {
      await get().loadBookArcs(firstBook.id)
    } else {
      set({ bookArcEntries: [] })
    }
  },

  selectBook: async (bookId) => {
    const saved = await get().saveCurrentChapter()
    if (!saved) {
      return
    }

    const book = get().books.find((entry) => entry.id === bookId)
    set({
      selectedBookId: bookId,
      selectedSeriesId: book?.seriesId,
      currentChapter: undefined,
      lastOpenedChapterId: undefined,
      chapterSnapshots: [],
      chapterConflict: undefined,
      isChapterDirty: false,
      saveState: 'idle',
      saveError: undefined,
      saveErrorChapterId: undefined,
      centerView: { type: 'dashboard' }
    })
    await get().loadBibleEntries(get().bibleScope)
    await get().loadAllRelevantBibleEntries()
    await get().loadBookArcs(bookId)
  },

  openChapter: async (chapterId, highlight) => {
    const chapterSummary = get().chapters.find((entry) => entry.id === chapterId)
    if (!chapterSummary) {
      return
    }

    const pendingSearchHighlight =
      typeof highlight === 'string'
        ? { chapterId, query: highlight, caseSensitive: false }
        : highlight
          ? { chapterId, query: highlight.query, caseSensitive: highlight.caseSensitive }
          : undefined

    // If this chapter is already loaded in memory, just focus its view without wiping dirty edits or conflict state.
    if (get().currentChapter?.id === chapterId) {
      set({
        centerView: { type: 'chapter', chapterId },
        selectedSeriesId: chapterSummary.seriesId,
        selectedBookId: chapterSummary.bookId,
        lastOpenedChapterId: chapterId,
        pendingSearchHighlight
      })
      return
    }

    const saved = await get().saveCurrentChapter()
    if (!saved) {
      return
    }

    const sourceChapterId = get().currentChapter?.id
    const editGenBeforeLoad = chapterEditGeneration
    workspaceMutationVersion += 1
    const requestSeq = ++openChapterRequestSeq

    try {
      const chapter = await window.api.chapters.get({
        seriesId: chapterSummary.seriesId,
        bookId: chapterSummary.bookId,
        chapterId
      })

      if (requestSeq !== openChapterRequestSeq) {
        return
      }

      // If the user kept typing in the previous chapter while the target chapter was loading,
      // flush those new keystrokes first and stay put if saving fails.
      if (
        sourceChapterId &&
        get().currentChapter?.id === sourceChapterId &&
        (get().isChapterDirty || chapterEditGeneration !== editGenBeforeLoad)
      ) {
        const flushed = await get().saveCurrentChapter()
        if (!flushed || requestSeq !== openChapterRequestSeq) {
          return
        }
      }

      set((state) => ({
        currentChapter: chapter,
        loadedDiskContentHash: chapter.contentHash,
        authoritativeContentVersion: state.authoritativeContentVersion + 1,
        lastOpenedChapterId: chapterId,
        selectedSeriesId: chapter.seriesId,
        selectedBookId: chapter.bookId,
        centerView: { type: 'chapter', chapterId },
        chapterConflict: undefined,
        chapterSnapshots: [],
        isChapterDirty: false,
        saveState: 'idle',
        saveError: undefined,
        saveErrorChapterId: undefined,
        saveWarning: undefined,
        pendingSearchHighlight
      }))
    } catch (error) {
      if (requestSeq !== openChapterRequestSeq) {
        return
      }
      set({ error: error instanceof Error ? error.message : 'Failed to open chapter' })
    }
  },

  openAdjacentChapter: async (direction) => {
    const { currentChapter, selectedBookId, chapters } = get()
    const activeChapterId = currentChapter?.id
    if (!activeChapterId || !selectedBookId) {
      return
    }

    const bookChapters = chapters.filter((chapter) => chapter.bookId === selectedBookId)
    const currentIndex = bookChapters.findIndex((chapter) => chapter.id === activeChapterId)
    const nextIndex = direction === 'prev' ? currentIndex - 1 : currentIndex + 1
    const nextChapter = bookChapters[nextIndex]
    if (nextChapter) {
      await get().openChapter(nextChapter.id)
    }
  },

  setCenterView: (view) => {
    const state = get()
    if (
      state.centerView.type === 'chapter' &&
      view.type !== 'chapter' &&
      state.isChapterDirty &&
      !state.chapterConflict
    ) {
      void state.saveCurrentChapter()
    }
    set({ centerView: view })
  },

  updateCurrentChapter: (updater) => {
    const currentChapter = get().currentChapter
    if (!currentChapter) {
      return
    }

    chapterEditGeneration += 1
    const nextChapter =
      typeof updater === 'function'
        ? updater(currentChapter)
        : {
            ...currentChapter,
            ...updater
          }

    set({
      currentChapter: {
        ...nextChapter,
        wordCount: calculateWordCount(nextChapter.content)
      },
      isChapterDirty: true,
      saveState: get().chapterConflict ? 'conflict' : 'idle',
      saveError: undefined,
      saveErrorChapterId: undefined
    })
  },

  saveCurrentChapter: async (options = {}) => {
    const force = options.force === true
    const skipRemoteExport = options.skipRemoteExport === true || closeFlushActive

    if (activeChapterSavePromise) {
      const previousOk = await activeChapterSavePromise
      if (!previousOk && !force) {
        return false
      }

      const latestState = get()
      if (
        latestState.currentChapter &&
        latestState.isChapterDirty &&
        latestState.saveState !== 'error' &&
        latestState.saveState !== 'conflict'
      ) {
        return get().saveCurrentChapter({
          ...options,
          skipRemoteExport: options.skipRemoteExport === true || closeFlushActive
        })
      }

      return previousOk
    }

    const { currentChapter, isChapterDirty, chapterConflict, loadedDiskContentHash } = get()
    if (!currentChapter) {
      return true
    }

    if (chapterConflict && !force && options.expectedRevision === undefined) {
      return false
    }

    if (!isChapterDirty && !force && options.expectedRevision === undefined) {
      return true
    }

    set({ saveState: 'saving', saveError: undefined, saveErrorChapterId: undefined })

    // Capture signature of pre-reconciled store state so beat reconciliation never triggers an infinite save loop.
    const snapshotSignature = getChapterSaveSignature(currentChapter)
    const restoreSeqAtStart = chapterRestoreSeq
    const reconciled = cloneChapterForSave({
      ...currentChapter,
      sceneBeats: reconcileSceneBeatsWithContent(currentChapter.sceneBeats, currentChapter.content),
      wordCount: calculateWordCount(currentChapter.content)
    })
    workspaceMutationVersion += 1

    activeChapterSavePromise = (async (): Promise<boolean> => {
      try {
        const result = await window.api.chapters.save({
          chapter: reconciled,
          expectedUpdatedAt: options.expectedUpdatedAt ?? reconciled.updatedAt,
          expectedRevision: options.expectedRevision ?? reconciled.revision,
          expectedContentHash: options.expectedContentHash ?? loadedDiskContentHash,
          force,
          skipRemoteExport
        })

        if (!result.ok) {
          set((state) =>
            state.currentChapter?.id === reconciled.id
              ? {
                  saveState: 'conflict',
                  chapterConflict: result.conflict,
                  saveError: result.conflict.message,
                  saveErrorChapterId: reconciled.id
                }
              : {}
          )
          return false
        }

        const summary = result.summary
        const recentSessions = await window.api.sessions.recent(7).catch(() => get().recentSessions)

        set((state) => {
          if (chapterRestoreSeq !== restoreSeqAtStart) {
            return { recentSessions }
          }

          const liveChapter = state.currentChapter
          const sameChapterIsStillOpen = liveChapter?.id === reconciled.id
          const liveChapterChangedSinceSnapshot =
            sameChapterIsStillOpen &&
            getChapterSaveSignature(liveChapter) !== snapshotSignature

          return {
            currentChapter: sameChapterIsStillOpen
              ? liveChapterChangedSinceSnapshot && liveChapter
                ? {
                    ...liveChapter,
                    updatedAt: summary.updatedAt,
                    revision: summary.revision
                  }
                : {
                    ...reconciled,
                    ...summary
                  }
              : liveChapter,
            loadedDiskContentHash: sameChapterIsStillOpen
              ? summary.contentHash
              : state.loadedDiskContentHash,
            chapters: state.chapters.map((chapter) =>
              chapter.id === summary.id ? summary : chapter
            ),
            recentSessions,
            isChapterDirty:
              sameChapterIsStillOpen && !liveChapterChangedSinceSnapshot
                ? false
                : state.isChapterDirty,
            saveState:
              sameChapterIsStillOpen && liveChapterChangedSinceSnapshot ? 'saving' : 'saved',
            saveError: undefined,
            saveErrorChapterId: undefined,
            saveWarning: result.warning,
            chapterConflict: undefined
          }
        })

        return true
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to save chapter'
        set((state) =>
          state.currentChapter?.id === reconciled.id
            ? {
                saveState: 'error',
                saveError: message,
                saveErrorChapterId: reconciled.id
              }
            : { error: message }
        )
        return false
      } finally {
        activeChapterSavePromise = null
      }
    })()

    const ok = await activeChapterSavePromise
    if (!ok) {
      return false
    }

    const latestState = get()
    if (
      chapterRestoreSeq === restoreSeqAtStart &&
      latestState.currentChapter &&
      latestState.isChapterDirty &&
      latestState.saveState !== 'error' &&
      latestState.saveState !== 'conflict'
    ) {
      return get().saveCurrentChapter({ skipRemoteExport: skipRemoteExport || closeFlushActive })
    }

    return true
  },

  resolveChapterConflict: async (resolution) => {
    const { chapterConflict, currentChapter, isChapterDirty } = get()
    if (!chapterConflict) {
      return
    }

    if (resolution === 'keep-mine') {
      // Condition the overwrite on the exact inspected disk revision/hash so if disk changed AGAIN
      // since the conflict appeared, a fresh conflict is surfaced instead of silently clobbering it.
      set({ chapterConflict: undefined, saveError: undefined, saveErrorChapterId: undefined })
      await get().saveCurrentChapter({
        force: false,
        expectedRevision: chapterConflict.diskChapter.revision,
        expectedUpdatedAt: chapterConflict.diskChapter.updatedAt,
        expectedContentHash: chapterConflict.diskChapter.contentHash
      })
      await get().loadChapterHistory()
      return
    }

    const targetChapterId = chapterConflict.diskChapter.id
    const editGenAtStart = chapterEditGeneration

    // Before discarding local edits for Load Disk Version, preserve any additional edits typed after the conflict.
    // Fail closed if backup or fresh disk read fails so unsaved edits are never silently discarded.
    try {
      if (currentChapter && isChapterDirty) {
        await window.api.chapters.history.createSnapshot({
          seriesId: currentChapter.seriesId,
          bookId: currentChapter.bookId,
          chapterId: currentChapter.id,
          chapter: cloneChapterForSave(currentChapter),
          reason: 'conflict-local',
          label: 'Local draft before loading disk version'
        })
      }

      const diskChapter = await window.api.chapters.get({
        seriesId: chapterConflict.diskChapter.seriesId,
        bookId: chapterConflict.diskChapter.bookId,
        chapterId: targetChapterId
      })

      const latest = get()
      if (
        latest.currentChapter?.id !== targetChapterId ||
        chapterEditGeneration !== editGenAtStart
      ) {
        set({
          error:
            'You continued typing while loading the disk version. Your edits were kept; choose Load Disk Version again if you still want to replace them.'
        })
        return
      }

      set((state) => ({
        currentChapter: diskChapter,
        loadedDiskContentHash: diskChapter.contentHash,
        authoritativeContentVersion: state.authoritativeContentVersion + 1,
        chapters: state.chapters.map((chapter) =>
          chapter.id === diskChapter.id
            ? {
                ...chapter,
                title: diskChapter.title,
                status: diskChapter.status,
                updatedAt: diskChapter.updatedAt,
                revision: diskChapter.revision,
                contentHash: diskChapter.contentHash,
                wordCount: diskChapter.wordCount,
                wordCountGoal: diskChapter.wordCountGoal,
                sceneBeats: diskChapter.sceneBeats,
                notes: diskChapter.notes
              }
            : chapter
        ),
        chapterConflict: undefined,
        isChapterDirty: false,
        saveState: 'saved',
        saveError: undefined,
        saveErrorChapterId: undefined
      }))
      await get().loadChapterHistory()
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? `Could not load disk version safely: ${error.message}`
            : 'Could not load disk version safely; your local draft was kept.'
      })
    }
  },

  loadChapterHistory: async (chapterId) => {
    const targetChapter = get().currentChapter
    const resolvedChapterId = chapterId ?? targetChapter?.id
    if (!resolvedChapterId || !targetChapter) {
      return
    }

    set({ loadingSnapshots: true })
    try {
      const snapshots = await window.api.chapters.history.list({
        seriesId: targetChapter.seriesId,
        bookId: targetChapter.bookId,
        chapterId: resolvedChapterId
      })
      if (get().currentChapter?.id === resolvedChapterId) {
        set({ chapterSnapshots: snapshots })
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to load version history' })
    } finally {
      set({ loadingSnapshots: false })
    }
  },

  createChapterCheckpoint: async (label) => {
    const currentChapter = get().currentChapter
    if (!currentChapter) {
      return
    }

    try {
      if (get().isChapterDirty) {
        const saved = await get().saveCurrentChapter()
        if (!saved) {
          return
        }
      }

      const latestChapter = get().currentChapter
      if (!latestChapter) {
        return
      }

      await window.api.chapters.history.createSnapshot({
        seriesId: latestChapter.seriesId,
        bookId: latestChapter.bookId,
        chapterId: latestChapter.id,
        label
      })
      await get().loadChapterHistory(latestChapter.id)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to create checkpoint' })
    }
  },

  restoreChapterSnapshot: async (snapshotId) => {
    chapterRestoreSeq += 1
    while (activeChapterSavePromise) {
      await activeChapterSavePromise
    }

    const { currentChapter, isChapterDirty } = get()
    if (!currentChapter) {
      return
    }

    const targetChapterId = currentChapter.id
    const editGenAtStart = chapterEditGeneration

    try {
      workspaceMutationVersion += 1
      const restored = await window.api.chapters.history.restore({
        seriesId: currentChapter.seriesId,
        bookId: currentChapter.bookId,
        chapterId: currentChapter.id,
        snapshotId,
        unsavedCurrentChapter: isChapterDirty ? cloneChapterForSave(currentChapter) : undefined
      })

      // If the user switched chapters or continued typing while restore IPC was in flight,
      // preserve their post-click edits safely and never silently discard keystrokes typed during backup.
      const latest = get()
      if (latest.currentChapter?.id !== targetChapterId) {
        set((state) => ({
          chapters: state.chapters.map((chapter) =>
            chapter.id === restored.summary.id ? restored.summary : chapter
          )
        }))
        return
      }

      if (chapterEditGeneration !== editGenAtStart && latest.currentChapter) {
        const editGenBeforeExtraBackup = chapterEditGeneration
        await window.api.chapters.history.createSnapshot({
          seriesId: latest.currentChapter.seriesId,
          bookId: latest.currentChapter.bookId,
          chapterId: latest.currentChapter.id,
          chapter: cloneChapterForSave(latest.currentChapter),
          reason: 'conflict-local',
          label: 'Edits typed during version restore'
        })

        // If the user is STILL typing or switched chapters while the extra backup ran, keep their live draft!
        const afterBackup = get()
        if (
          afterBackup.currentChapter?.id !== targetChapterId ||
          chapterEditGeneration !== editGenBeforeExtraBackup
        ) {
          set((state) => ({
            chapters: state.chapters.map((chapter) =>
              chapter.id === restored.summary.id ? restored.summary : chapter
            ),
            error:
              'You continued typing during restore. The restored version is on disk, and your live edits were kept in the editor.'
          }))
          return
        }
      }

      set((state) => ({
        currentChapter: restored.chapter,
        loadedDiskContentHash: restored.chapter.contentHash,
        authoritativeContentVersion: state.authoritativeContentVersion + 1,
        chapters: state.chapters.map((chapter) =>
          chapter.id === restored.summary.id ? restored.summary : chapter
        ),
        chapterConflict: undefined,
        isChapterDirty: false,
        saveState: 'saved',
        saveError: undefined,
        saveErrorChapterId: undefined
      }))

      await get().loadChapterHistory(restored.chapter.id)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to restore chapter version' })
    }
  },

  setChapterStatus: async (chapterId, status) => {
    const { currentChapter, chapters } = get()

    try {
      if (currentChapter?.id === chapterId) {
        get().updateCurrentChapter({ status })
        await get().saveCurrentChapter()
        return
      }

      const chapterSummary = chapters.find((chapter) => chapter.id === chapterId)
      if (!chapterSummary) {
        return
      }

      // Use atomic locked status patch in main process so concurrent prose edits are never clobbered.
      const saved = await window.api.chapters.setStatus({
        chapterId,
        bookId: chapterSummary.bookId,
        seriesId: chapterSummary.seriesId,
        status
      })

      set((state) => ({
        chapters: state.chapters.map((entry) => (entry.id === chapterId ? saved : entry))
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update chapter status' })
    }
  },

  loadBibleEntries: async (scope = get().bibleScope) => {
    const { selectedSeriesId, selectedBookId } = get()
    if (!selectedSeriesId) {
      set({ bibleEntries: [], bibleCategoryId: undefined })
      return
    }

    if (scope === 'book' && !selectedBookId) {
      set({ bibleEntries: [], bibleCategoryId: undefined })
      return
    }

    try {
      const entries = await window.api.bible.list({
        scope,
        seriesId: selectedSeriesId,
        bookId: scope === 'book' ? selectedBookId : undefined
      })

      const categories = getActiveCategories(
        get().series,
        get().books,
        selectedSeriesId,
        selectedBookId,
        scope
      )
      const existingCategoryId = get().bibleCategoryId

      set({
        bibleEntries: entries,
        bibleScope: scope,
        bibleCategoryId:
          existingCategoryId && categories.some((category) => category.id === existingCategoryId)
            ? existingCategoryId
            : categories[0]?.id
      })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to load story bible' })
    }
  },

  setBibleScope: async (scope) => {
    set({ bibleScope: scope })
    await get().loadBibleEntries(scope)
  },

  setBibleCategoryId: (categoryId) => set({ bibleCategoryId: categoryId }),
  setBibleSearchQuery: (query) => set({ bibleSearchQuery: query }),
  openBibleForm: (entry) => set({ bibleFormEntry: entry ?? null, bibleFormOpen: true }),
  closeBibleForm: () => set({ bibleFormEntry: null, bibleFormOpen: false }),
  openBibleDetail: (entry) => set({ bibleDetailEntry: entry }),
  setSearchModalOpen: (open) => set({ searchModalOpen: open }),
  setExportModalOpen: (open) => set({ exportModalOpen: open }),
  requestInsertIntoEditor: (text) =>
    set({ pendingInsertText: { id: Date.now(), text } }),
  clearPendingInsert: () => set({ pendingInsertText: undefined }),
  clearPendingSearchHighlight: () => set({ pendingSearchHighlight: undefined }),

  loadAllRelevantBibleEntries: async () => {
    const { selectedSeriesId, selectedBookId } = get()
    if (!selectedSeriesId) {
      set({ allBibleEntries: [] })
      return
    }
    try {
      const seriesEntries = await window.api.bible.list({
        scope: 'series',
        seriesId: selectedSeriesId
      })
      const bookEntries = selectedBookId
        ? await window.api.bible.list({
            scope: 'book',
            seriesId: selectedSeriesId,
            bookId: selectedBookId
          })
        : []
      set({ allBibleEntries: [...seriesEntries, ...bookEntries] })
    } catch {
      // Non-fatal for mention detection.
    }
  },

  loadBookArcs: async (bookId = get().selectedBookId) => {
    const { selectedSeriesId } = get()
    if (!selectedSeriesId || !bookId) {
      set({ bookArcEntries: [] })
      return
    }
    try {
      const entries = await window.api.bible.list({
        scope: 'book',
        seriesId: selectedSeriesId,
        bookId
      })
      set({
        bookArcEntries: entries
          .filter((entry) => entry.categoryId === 'arcs')
          .sort((left, right) => left.name.localeCompare(right.name))
      })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to load book arcs' })
    }
  },

  saveArcEntry: async (entry) => {
    try {
      const saved = await window.api.bible.save(entry)
      set((state) => ({
        bookArcEntries: upsertById(state.bookArcEntries, saved).sort((left, right) =>
          left.name.localeCompare(right.name)
        ),
        bibleEntries:
          state.bibleScope === 'book' && state.selectedBookId === saved.bookId
            ? upsertById(state.bibleEntries, saved).sort((left, right) =>
                left.name.localeCompare(right.name)
              )
            : state.bibleEntries,
        allBibleEntries: upsertById(state.allBibleEntries, saved)
      }))
      return saved
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to save arc' })
      throw error
    }
  },

  deleteArcEntry: async (entryId, bookId) => {
    const { selectedSeriesId } = get()
    if (!selectedSeriesId) {
      return
    }
    try {
      await window.api.bible.delete({
        entryId,
        scope: 'book',
        seriesId: selectedSeriesId,
        bookId
      })
      set((state) => ({
        bookArcEntries: state.bookArcEntries.filter((entry) => entry.id !== entryId),
        bibleEntries: state.bibleEntries.filter((entry) => entry.id !== entryId),
        allBibleEntries: state.allBibleEntries.filter((entry) => entry.id !== entryId)
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to delete arc' })
    }
  },

  saveBibleEntry: async (entry) => {
    try {
      const saved = await window.api.bible.save(entry)
      set((state) => {
        const belongsInCurrentBibleScope =
          saved.scope === state.bibleScope &&
          (saved.scope === 'series' || saved.bookId === state.selectedBookId)
        const belongsInCurrentBookArcs =
          saved.scope === 'book' &&
          saved.categoryId === 'arcs' &&
          saved.bookId === state.selectedBookId

        return {
          bibleEntries: belongsInCurrentBibleScope
            ? upsertById(state.bibleEntries, saved).sort((left, right) =>
                left.name.localeCompare(right.name)
              )
            : state.bibleEntries.filter((item) => item.id !== saved.id),
          allBibleEntries: upsertById(state.allBibleEntries, saved),
          bookArcEntries: belongsInCurrentBookArcs
            ? upsertById(state.bookArcEntries, saved).sort((left, right) =>
                left.name.localeCompare(right.name)
              )
            : state.bookArcEntries.filter((item) => item.id !== saved.id),
          bibleDetailEntry: state.bibleDetailEntry?.id === saved.id ? saved : state.bibleDetailEntry,
          bibleFormOpen: false,
          bibleFormEntry: null
        }
      })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to save bible entry' })
      throw error
    }
  },

  deleteBibleEntry: async (entryId) => {
    const state = get()
    const targetEntry =
      state.allBibleEntries.find((entry) => entry.id === entryId) ??
      state.bibleEntries.find((entry) => entry.id === entryId)

    const scope = targetEntry?.scope ?? state.bibleScope
    const seriesId = targetEntry?.seriesId ?? state.selectedSeriesId
    const bookId = scope === 'book' ? (targetEntry?.bookId ?? state.selectedBookId) : undefined

    if (!seriesId) {
      return
    }

    try {
      await window.api.bible.delete({
        entryId,
        scope,
        seriesId,
        bookId
      })

      set((current) => ({
        bibleEntries: current.bibleEntries.filter((entry) => entry.id !== entryId),
        allBibleEntries: current.allBibleEntries.filter((entry) => entry.id !== entryId),
        bookArcEntries: current.bookArcEntries.filter((entry) => entry.id !== entryId),
        bibleDetailEntry: current.bibleDetailEntry?.id === entryId ? null : current.bibleDetailEntry
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to delete bible entry' })
    }
  },

  updateSettings: async (patch) => {
    const currentSettings = get().settings
    if (!currentSettings) {
      return
    }

    try {
      const nextSettings = await window.api.workspace.updateSettings({
        ...currentSettings,
        ...patch,
        googleAuth: patch.googleAuth
          ? {
              connected:
                patch.googleAuth.connected ?? currentSettings.googleAuth?.connected ?? false,
              email: patch.googleAuth.email ?? currentSettings.googleAuth?.email,
              clientId: patch.googleAuth.clientId ?? currentSettings.googleAuth?.clientId,
              hasClientSecret:
                patch.googleAuth.hasClientSecret ?? currentSettings.googleAuth?.hasClientSecret,
              expiryDate: patch.googleAuth.expiryDate ?? currentSettings.googleAuth?.expiryDate,
              grantedScopes:
                patch.googleAuth.grantedScopes ?? currentSettings.googleAuth?.grantedScopes
            }
          : currentSettings.googleAuth
      })
      if (patch.focusModeEnabled !== undefined) {
        localFocusModeOverride = undefined
      }
      if (patch.showRightPanel !== undefined) {
        localRightPanelOverride = undefined
      }
      set({ settings: nextSettings })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to update settings' })
      throw error
    }
  },

  toggleLeftSidebar: () =>
    set((state) => ({ leftSidebarOpen: !state.leftSidebarOpen })),

  setCompactBibleDrawerOpen: (open) => set({ compactBibleDrawerOpen: open }),

  toggleTypewriterScroll: () =>
    set((state) => ({ typewriterScroll: !state.typewriterScroll })),

  toggleBiblePanel: async () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1200) {
      set((state) => ({ compactBibleDrawerOpen: !state.compactBibleDrawerOpen }))
      return
    }

    const settings = get().settings
    if (!settings) {
      return
    }

    const nextShow = !settings.showRightPanel
    localRightPanelOverride = nextShow
    set({ settings: { ...settings, showRightPanel: nextShow } })
    try {
      await get().updateSettings({ showRightPanel: nextShow })
    } catch {
      // Keep local override active across background refreshes until persistence succeeds.
    }
  },

  toggleFocusMode: async () => {
    const settings = get().settings
    if (!settings) {
      return
    }

    const nextFocus = !settings.focusModeEnabled
    localFocusModeOverride = nextFocus
    // Update UI immediately and keep local override across workspace refreshes so disk errors can never trap Focus Mode.
    set({ settings: { ...settings, focusModeEnabled: nextFocus } })
    try {
      await get().updateSettings({ focusModeEnabled: nextFocus })
    } catch {
      // Keep local override active across background refreshes until persistence succeeds.
    }
  },

  rerunSetup: async () => {
    try {
      const saved = await get().saveCurrentChapter()
      if (!saved) {
        return
      }
      await window.api.workspace.rerunSetup()
      set({
        setupCompleted: false,
        workspaceMissing: false,
        missingStoragePath: undefined,
        bootstrapping: false
      })
      await get().bootstrapApp()
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to rerun setup' })
    }
  },

  dismissError: () => set({ error: undefined }),
  dismissSaveWarning: () => set({ saveWarning: undefined }),
  dismissWorkspaceWarnings: () => {
    set({ workspaceWarnings: [] })
    void window.api.workspace.dismissWarnings().catch(() => undefined)
  }
}))

function hydrateWorkspaceState(
  set: (partial: Partial<AppState>) => void,
  get: () => AppState,
  snapshot: WorkspaceSnapshot
): void {
  const previousState = get()
  const selectedSeriesId =
    previousState.selectedSeriesId &&
    snapshot.series.some((series) => series.id === previousState.selectedSeriesId)
      ? previousState.selectedSeriesId
      : snapshot.series[0]?.id

  const selectedBookId =
    previousState.selectedBookId &&
    snapshot.books.some(
      (book) => book.id === previousState.selectedBookId && book.seriesId === selectedSeriesId
    )
      ? previousState.selectedBookId
      : snapshot.books.find((book) => book.seriesId === selectedSeriesId)?.id

  const effectiveSettings = {
    ...snapshot.settings,
    ...(localFocusModeOverride !== undefined ? { focusModeEnabled: localFocusModeOverride } : {}),
    ...(localRightPanelOverride !== undefined ? { showRightPanel: localRightPanelOverride } : {})
  }

  set({
    settings: effectiveSettings,
    series: snapshot.series,
    books: snapshot.books,
    chapters: snapshot.chapters,
    recentSessions: snapshot.recentSessions,
    selectedSeriesId,
    selectedBookId,
    setupCompleted: snapshot.settings.hasCompletedSetup,
    workspaceMissing: false,
    missingStoragePath: undefined,
    workspaceWarnings: snapshot.warnings ?? [],
    centerView:
      previousState.centerView.type === 'settings'
        ? previousState.centerView
        : previousState.centerView.type === 'arc-planner' && selectedBookId
          ? { type: 'arc-planner', bookId: selectedBookId }
          : previousState.centerView
  })
}

function upsertById<T extends { id: string }>(items: T[], nextItem: T): T[] {
  const existing = items.some((item) => item.id === nextItem.id)
  return existing
    ? items.map((item) => (item.id === nextItem.id ? nextItem : item))
    : [...items, nextItem]
}

function getActiveCategories(
  series: Series[],
  books: Book[],
  selectedSeriesId: string | undefined,
  selectedBookId: string | undefined,
  scope: BibleScope
): BibleCategory[] {
  if (scope === 'series') {
    return series.find((entry) => entry.id === selectedSeriesId)?.bibleCategories ?? []
  }

  return books.find((entry) => entry.id === selectedBookId)?.bibleCategories ?? []
}

export function getChapterStatusLabel(status: ChapterStatus): string {
  return STATUS_LABELS[status]
}

function cloneChapterForSave(chapter: Chapter): Chapter {
  return JSON.parse(JSON.stringify(chapter)) as Chapter
}

function formatFriendlyStorageError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim()
  if (/ENOTDIR/i.test(cleaned)) {
    return 'That path points to a file instead of a folder. Please choose a directory for your workspace.'
  }
  if (/EACCES|EPERM/i.test(cleaned)) {
    return 'WritingTool does not have permission to write to that folder. Please choose another folder.'
  }
  if (/EROFS/i.test(cleaned)) {
    return 'That folder is on a read-only drive. Please choose a writable folder.'
  }
  if (/ENOSPC/i.test(cleaned)) {
    return 'There is not enough free disk space in that location. Free up space or choose another folder.'
  }
  return cleaned || fallback
}

function getChapterSaveSignature(chapter: Chapter | undefined): string {
  if (!chapter) {
    return ''
  }

  return JSON.stringify({
    id: chapter.id,
    title: chapter.title,
    status: chapter.status,
    notes: chapter.notes ?? '',
    wordCountGoal: chapter.wordCountGoal ?? null,
    content: chapter.content,
    sceneBeats: chapter.sceneBeats
  })
}
