import { create } from 'zustand'
import type {
  AppSettings,
  BibleEntry,
  BibleScope,
  Book,
  BootstrapPayload,
  Chapter,
  ChapterStatus,
  ChapterSummary,
  Series,
  WorkspaceSnapshot,
  WordCountSession
} from '@shared/types'
import { STATUS_LABELS } from '@shared/types'
import { calculateWordCount, reconcileSceneBeatsWithContent } from '@shared/utils'

type ChapterUpdater = Partial<Chapter> | ((chapter: Chapter) => Chapter)

let activeChapterSavePromise: Promise<void> | null = null

export type CenterView =
  | { type: 'dashboard' }
  | { type: 'chapter'; chapterId: string }
  | { type: 'arc-planner'; bookId: string }
  | { type: 'settings' }

interface AppState {
  bootstrapping: boolean
  loadingWorkspace: boolean
  setupCompleted: boolean
  bootstrapPayload?: BootstrapPayload
  settings?: AppSettings
  series: Series[]
  books: Book[]
  chapters: ChapterSummary[]
  currentChapter?: Chapter
  selectedSeriesId?: string
  selectedBookId?: string
  centerView: CenterView
  bibleEntries: BibleEntry[]
  bibleScope: BibleScope
  bibleCategoryId?: string
  bibleSearchQuery: string
  bibleFormEntry?: BibleEntry | null
  bibleFormOpen: boolean
  recentSessions: WordCountSession[]
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  saveError?: string
  isChapterDirty: boolean
  error?: string
  bootstrapApp: () => Promise<void>
  loadWorkspace: () => Promise<void>
  completeSetup: (input: { storagePath: string; manualStoragePath?: boolean }) => Promise<void>
  createSeries: (name: string) => Promise<void>
  createBook: (title: string) => Promise<void>
  createChapter: (title: string) => Promise<void>
  selectSeries: (seriesId: string) => Promise<void>
  selectBook: (bookId: string) => Promise<void>
  openChapter: (chapterId: string) => Promise<void>
  openAdjacentChapter: (direction: 'prev' | 'next') => Promise<void>
  setCenterView: (view: CenterView) => void
  updateCurrentChapter: (updater: ChapterUpdater) => void
  saveCurrentChapter: () => Promise<void>
  setChapterStatus: (chapterId: string, status: ChapterStatus) => Promise<void>
  loadBibleEntries: (scope?: BibleScope) => Promise<void>
  setBibleScope: (scope: BibleScope) => Promise<void>
  setBibleCategoryId: (categoryId?: string) => void
  setBibleSearchQuery: (query: string) => void
  openBibleForm: (entry?: BibleEntry | null) => void
  closeBibleForm: () => void
  saveBibleEntry: (entry: BibleEntry) => Promise<void>
  deleteBibleEntry: (entryId: string) => Promise<void>
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  toggleBiblePanel: () => Promise<void>
  toggleFocusMode: () => Promise<void>
  rerunSetup: () => Promise<void>
}

const defaultCenterView: CenterView = { type: 'dashboard' }

export const useAppStore = create<AppState>((set, get) => ({
  bootstrapping: true,
  loadingWorkspace: false,
  setupCompleted: false,
  series: [],
  books: [],
  chapters: [],
  centerView: defaultCenterView,
  bibleEntries: [],
  bibleScope: 'series',
  bibleSearchQuery: '',
  bibleFormEntry: null,
  bibleFormOpen: false,
  recentSessions: [],
  saveState: 'idle',
  isChapterDirty: false,

  bootstrapApp: async () => {
    set({ bootstrapping: true, error: undefined })

    try {
      const bootstrapPayload = await window.api.workspace.bootstrap()
      set({
        bootstrapPayload,
        settings: bootstrapPayload.settings,
        setupCompleted: bootstrapPayload.setupCompleted
      })

      if (bootstrapPayload.setupCompleted && bootstrapPayload.settings) {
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
    set({ loadingWorkspace: true, error: undefined })

    try {
      const snapshot = await window.api.workspace.load()
      hydrateWorkspaceState(set, get, snapshot)
      const activeChapter = get().currentChapter

      if (activeChapter) {
        const refreshedSummary = snapshot.chapters.find((chapter) => chapter.id === activeChapter.id)

        if (refreshedSummary) {
          if (refreshedSummary.updatedAt !== activeChapter.updatedAt) {
            const refreshedChapter = await window.api.chapters.get({
              seriesId: refreshedSummary.seriesId,
              bookId: refreshedSummary.bookId,
              chapterId: refreshedSummary.id
            })
            set({ currentChapter: refreshedChapter })
          }
        } else {
          set({ currentChapter: undefined })
        }
      }

      const { selectedSeriesId, selectedBookId } = get()

      if (selectedSeriesId) {
        await get().loadBibleEntries(get().bibleScope)
      } else if (selectedBookId) {
        await get().loadBibleEntries('book')
      }
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to load workspace'
      })
    } finally {
      set({ bootstrapping: false, loadingWorkspace: false })
    }
  },

  completeSetup: async (input) => {
    set({ bootstrapping: true, error: undefined })

    try {
      const snapshot = await window.api.workspace.initialize(input)
      hydrateWorkspaceState(set, get, snapshot)
      set({ setupCompleted: true, bootstrapping: false })
      await get().loadBibleEntries('series')
    } catch (error) {
      set({
        bootstrapping: false,
        error: error instanceof Error ? error.message : 'Failed to complete setup'
      })
    }
  },

  createSeries: async (name) => {
    const series = await window.api.series.create(name)
    set((state) => ({
      series: [...state.series, series].sort((left, right) => left.name.localeCompare(right.name)),
      selectedSeriesId: series.id,
      selectedBookId: undefined,
      centerView: { type: 'dashboard' }
    }))
    await get().loadBibleEntries('series')
  },

  createBook: async (title) => {
    const selectedSeriesId = get().selectedSeriesId
    if (!selectedSeriesId) {
      return
    }

    const book = await window.api.books.create({
      seriesId: selectedSeriesId,
      title
    })
    set((state) => ({
      books: [...state.books, book].sort((left, right) => left.title.localeCompare(right.title)),
      selectedBookId: book.id,
      centerView: { type: 'dashboard' }
    }))
    await get().loadBibleEntries(get().bibleScope)
  },

  createChapter: async (title) => {
    const { selectedSeriesId, selectedBookId } = get()
    if (!selectedSeriesId || !selectedBookId) {
      return
    }

    const chapter = await window.api.chapters.create({
      seriesId: selectedSeriesId,
      bookId: selectedBookId,
      title
    })
    set((state) => ({
      chapters: [...state.chapters, chapter].sort((left, right) => left.sortOrder - right.sortOrder)
    }))
    await get().openChapter(chapter.id)
  },

  selectSeries: async (seriesId) => {
    await get().saveCurrentChapter()
    const firstBook = get()
      .books.filter((book) => book.seriesId === seriesId)
      .sort((left, right) => left.title.localeCompare(right.title))[0]

    set({
      selectedSeriesId: seriesId,
      selectedBookId: firstBook?.id,
      currentChapter: undefined,
      centerView: { type: 'dashboard' }
    })
    await get().loadBibleEntries(get().bibleScope)
  },

  selectBook: async (bookId) => {
    await get().saveCurrentChapter()
    const book = get().books.find((entry) => entry.id === bookId)
    set({
      selectedBookId: bookId,
      selectedSeriesId: book?.seriesId,
      currentChapter: undefined,
      centerView: { type: 'dashboard' }
    })
    await get().loadBibleEntries(get().bibleScope)
  },

  openChapter: async (chapterId) => {
    const chapterSummary = get().chapters.find((entry) => entry.id === chapterId)
    if (!chapterSummary) {
      return
    }

    await get().saveCurrentChapter()
    const chapter = await window.api.chapters.get({
      seriesId: chapterSummary.seriesId,
      bookId: chapterSummary.bookId,
      chapterId
    })
    set({
      currentChapter: chapter,
      selectedSeriesId: chapter.seriesId,
      selectedBookId: chapter.bookId,
      centerView: { type: 'chapter', chapterId },
      isChapterDirty: false,
      saveState: 'idle',
      saveError: undefined
    })
  },

  openAdjacentChapter: async (direction) => {
    const { currentChapter, selectedBookId, chapters } = get()
    const activeChapterId = currentChapter?.id
    if (!activeChapterId || !selectedBookId) {
      return
    }

    const bookChapters = chapters
      .filter((chapter) => chapter.bookId === selectedBookId)
      .sort((left, right) => left.sortOrder - right.sortOrder)
    const currentIndex = bookChapters.findIndex((chapter) => chapter.id === activeChapterId)
    const nextIndex = direction === 'prev' ? currentIndex - 1 : currentIndex + 1
    const nextChapter = bookChapters[nextIndex]
    if (nextChapter) {
      await get().openChapter(nextChapter.id)
    }
  },

  setCenterView: (view) => set({ centerView: view }),

  updateCurrentChapter: (updater) => {
    const currentChapter = get().currentChapter
    if (!currentChapter) {
      return
    }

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
      saveState: 'idle'
    })
  },

  saveCurrentChapter: async () => {
    if (activeChapterSavePromise) {
      await activeChapterSavePromise

      const latestState = get()
      if (
        latestState.currentChapter &&
        latestState.isChapterDirty &&
        latestState.saveState !== 'error'
      ) {
        await get().saveCurrentChapter()
      }

      return
    }

    const { currentChapter, isChapterDirty } = get()
    if (!currentChapter || !isChapterDirty) {
      return
    }

    set({ saveState: 'saving', saveError: undefined })

    const reconciled = cloneChapterForSave({
      ...currentChapter,
      sceneBeats: reconcileSceneBeatsWithContent(currentChapter.sceneBeats, currentChapter.content),
      wordCount: calculateWordCount(currentChapter.content)
    })
    const snapshotSignature = getChapterSaveSignature(reconciled)

    activeChapterSavePromise = (async () => {
      try {
        const summary = await window.api.chapters.update(reconciled)
        const recentSessions = await window.api.sessions.recent(7)

        set((state) => {
          const liveChapter = state.currentChapter
          const sameChapterIsStillOpen = liveChapter?.id === reconciled.id
          const liveChapterChangedSinceSnapshot =
            sameChapterIsStillOpen &&
            getChapterSaveSignature(liveChapter) !== snapshotSignature

          return {
            currentChapter:
              sameChapterIsStillOpen && !liveChapterChangedSinceSnapshot
                ? {
                    ...reconciled,
                    ...summary
                  }
                : liveChapter,
            chapters: state.chapters
              .map((chapter) => (chapter.id === summary.id ? summary : chapter))
              .sort((left, right) => left.sortOrder - right.sortOrder),
            recentSessions,
            isChapterDirty:
              sameChapterIsStillOpen && !liveChapterChangedSinceSnapshot
                ? false
                : state.isChapterDirty,
            saveState:
              sameChapterIsStillOpen && liveChapterChangedSinceSnapshot ? 'saving' : 'saved',
            saveError: undefined
          }
        })
      } catch (error) {
        set({
          saveState: 'error',
          saveError: error instanceof Error ? error.message : 'Failed to save chapter'
        })
      } finally {
        activeChapterSavePromise = null
      }
    })()

    await activeChapterSavePromise

    const latestState = get()
    if (
      latestState.currentChapter &&
      latestState.isChapterDirty &&
      latestState.saveState !== 'error'
    ) {
      await get().saveCurrentChapter()
    }
  },

  setChapterStatus: async (chapterId, status) => {
    const { currentChapter, chapters } = get()

    if (currentChapter?.id === chapterId) {
      get().updateCurrentChapter({ status })
      await get().saveCurrentChapter()
      return
    }

    const chapterSummary = chapters.find((chapter) => chapter.id === chapterId)
    if (!chapterSummary) {
      return
    }

    const chapter = await window.api.chapters.get({
      chapterId,
      bookId: chapterSummary.bookId,
      seriesId: chapterSummary.seriesId
    })
    const saved = await window.api.chapters.update({
      ...chapter,
      status
    })

    set((state) => ({
      chapters: state.chapters.map((entry) => (entry.id === chapterId ? saved : entry))
    }))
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

    const entries = await window.api.bible.list({
      scope,
      seriesId: selectedSeriesId,
      bookId: scope === 'book' ? selectedBookId : undefined
    })

    const categories = getActiveCategories(get().series, get().books, selectedSeriesId, selectedBookId, scope)
    const existingCategoryId = get().bibleCategoryId

    set({
      bibleEntries: entries,
      bibleScope: scope,
      bibleCategoryId:
        existingCategoryId && categories.some((category) => category.id === existingCategoryId)
          ? existingCategoryId
          : categories[0]?.id
    })
  },

  setBibleScope: async (scope) => {
    set({ bibleScope: scope })
    await get().loadBibleEntries(scope)
  },

  setBibleCategoryId: (categoryId) => set({ bibleCategoryId: categoryId }),
  setBibleSearchQuery: (query) => set({ bibleSearchQuery: query }),
  openBibleForm: (entry) => set({ bibleFormEntry: entry ?? null, bibleFormOpen: true }),
  closeBibleForm: () => set({ bibleFormEntry: null, bibleFormOpen: false }),

  saveBibleEntry: async (entry) => {
    const saved = await window.api.bible.save(entry)
    set((state) => ({
      bibleEntries: upsertById(state.bibleEntries, saved).sort((left, right) =>
        left.name.localeCompare(right.name)
      ),
      bibleFormOpen: false,
      bibleFormEntry: null
    }))
  },

  deleteBibleEntry: async (entryId) => {
    const { selectedSeriesId, selectedBookId, bibleScope } = get()
    if (!selectedSeriesId) {
      return
    }

    await window.api.bible.delete({
      entryId,
      scope: bibleScope,
      seriesId: selectedSeriesId,
      bookId: bibleScope === 'book' ? selectedBookId : undefined
    })

    set((state) => ({
      bibleEntries: state.bibleEntries.filter((entry) => entry.id !== entryId)
    }))
  },

  updateSettings: async (patch) => {
    const currentSettings = get().settings
    if (!currentSettings) {
      return
    }

    const nextSettings = await window.api.workspace.updateSettings({
      ...currentSettings,
      ...patch,
      googleAuth: patch.googleAuth
        ? {
            connected: patch.googleAuth.connected ?? currentSettings.googleAuth?.connected ?? false,
            email: patch.googleAuth.email ?? currentSettings.googleAuth?.email,
            clientId: patch.googleAuth.clientId ?? currentSettings.googleAuth?.clientId,
            clientSecret: patch.googleAuth.clientSecret ?? currentSettings.googleAuth?.clientSecret,
            accessToken: patch.googleAuth.accessToken ?? currentSettings.googleAuth?.accessToken,
            refreshToken: patch.googleAuth.refreshToken ?? currentSettings.googleAuth?.refreshToken,
            expiryDate: patch.googleAuth.expiryDate ?? currentSettings.googleAuth?.expiryDate,
            grantedScopes: patch.googleAuth.grantedScopes ?? currentSettings.googleAuth?.grantedScopes
          }
        : currentSettings.googleAuth
    })
    set({ settings: nextSettings })
  },

  toggleBiblePanel: async () => {
    const settings = get().settings
    if (!settings) {
      return
    }

    await get().updateSettings({
      showRightPanel: !settings.showRightPanel
    })
  },

  toggleFocusMode: async () => {
    const settings = get().settings
    if (!settings) {
      return
    }

    await get().updateSettings({
      focusModeEnabled: !settings.focusModeEnabled
    })
  },

  rerunSetup: async () => {
    await window.api.workspace.rerunSetup()
    set({
      setupCompleted: false,
      bootstrapping: false
    })
    await get().bootstrapApp()
  }
}))

function hydrateWorkspaceState(
  set: (partial: Partial<AppState>) => void,
  get: () => AppState,
  snapshot: WorkspaceSnapshot
): void {
  const previousState = get()
  const selectedSeriesId =
    previousState.selectedSeriesId && snapshot.series.some((series) => series.id === previousState.selectedSeriesId)
      ? previousState.selectedSeriesId
      : snapshot.series[0]?.id

  const selectedBookId =
    previousState.selectedBookId &&
    snapshot.books.some(
      (book) => book.id === previousState.selectedBookId && book.seriesId === selectedSeriesId
    )
      ? previousState.selectedBookId
      : snapshot.books.find((book) => book.seriesId === selectedSeriesId)?.id

  set({
    settings: snapshot.settings,
    series: snapshot.series,
    books: snapshot.books,
    chapters: snapshot.chapters,
    recentSessions: snapshot.recentSessions,
    selectedSeriesId,
    selectedBookId,
    setupCompleted: snapshot.settings.hasCompletedSetup,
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
  return existing ? items.map((item) => (item.id === nextItem.id ? nextItem : item)) : [...items, nextItem]
}

function getActiveCategories(
  series: Series[],
  books: Book[],
  selectedSeriesId: string | undefined,
  selectedBookId: string | undefined,
  scope: BibleScope
) {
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

function getChapterSaveSignature(chapter: Chapter | undefined): string {
  if (!chapter) {
    return ''
  }

  return JSON.stringify({
    id: chapter.id,
    title: chapter.title,
    status: chapter.status,
    notes: chapter.notes ?? '',
    content: chapter.content,
    sceneBeats: chapter.sceneBeats
  })
}
