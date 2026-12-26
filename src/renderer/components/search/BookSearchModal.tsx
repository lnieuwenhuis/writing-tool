import { useEffect, useState } from 'react'
import { BookOpen, BookText, Replace, Search } from 'lucide-react'
import type { BookSearchResponse } from '@shared/types'
import { useAppStore } from '@renderer/stores/use-app-store'
import { Button, EmptyState, Input, Modal } from '../common/ui'

export function BookSearchModal(): JSX.Element | null {
  const open = useAppStore((state) => state.searchModalOpen)
  const setOpen = useAppStore((state) => state.setSearchModalOpen)
  const selectedSeriesId = useAppStore((state) => state.selectedSeriesId)
  const selectedBookId = useAppStore((state) => state.selectedBookId)
  const books = useAppStore((state) => state.books)
  const allBibleEntries = useAppStore((state) => state.allBibleEntries)
  const openChapter = useAppStore((state) => state.openChapter)
  const openBibleDetail = useAppStore((state) => state.openBibleDetail)
  const loadWorkspace = useAppStore((state) => state.loadWorkspace)
  const saveCurrentChapter = useAppStore((state) => state.saveCurrentChapter)

  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [showReplace, setShowReplace] = useState(false)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [includeBible, setIncludeBible] = useState(true)
  const [searching, setSearching] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [results, setResults] = useState<BookSearchResponse | null>(null)
  const [replaceMessage, setReplaceMessage] = useState<string | undefined>()
  const [searchError, setSearchError] = useState<string | undefined>()

  const activeBook = books.find((book) => book.id === selectedBookId)

  useEffect(() => {
    if (!open) {
      setShowReplace(false)
      setReplaceMessage(undefined)
      setSearchError(undefined)
    }
  }, [open])

  useEffect(() => {
    if (!open || !selectedSeriesId || !selectedBookId) {
      return
    }

    const trimmed = query.trim()
    if (!trimmed) {
      setResults(null)
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      setSearching(true)
      setSearchError(undefined)
      void saveCurrentChapter()
        .then(() =>
          window.api.books.search({
            seriesId: selectedSeriesId,
            bookId: selectedBookId,
            query: trimmed,
            caseSensitive,
            wholeWord,
            includeBible
          })
        )
        .then((response) => {
          if (!cancelled) {
            setResults(response)
          }
        })
        .catch((error) => {
          if (!cancelled) {
            setSearchError(error instanceof Error ? error.message : 'Search failed')
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearching(false)
          }
        })
    }, 180)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    open,
    selectedSeriesId,
    selectedBookId,
    query,
    caseSensitive,
    wholeWord,
    includeBible,
    saveCurrentChapter
  ])

  const handleReplaceAll = async (): Promise<void> => {
    if (!selectedSeriesId || !selectedBookId || !query.trim()) {
      return
    }
    setReplacing(true)
    setReplaceMessage(undefined)
    setSearchError(undefined)
    try {
      const saved = await saveCurrentChapter()
      if (!saved) {
        setSearchError('Resolve or save your active chapter before running book-wide replace.')
        return
      }
      const res = await window.api.books.replace({
        seriesId: selectedSeriesId,
        bookId: selectedBookId,
        query: query.trim(),
        replacement,
        caseSensitive,
        wholeWord
      })
      if (res.chaptersModified > 0 || (res.failedChapters && res.failedChapters.length > 0)) {
        await loadWorkspace()
      }
      setReplaceMessage(
        res.replacementsMade > 0
          ? `Replaced ${res.replacementsMade} match(es) across ${res.chaptersModified} chapter(s). A checkpoint was saved before each edit.`
          : 'No body prose matches replaced.'
      )
      if (res.failedChapters && res.failedChapters.length > 0) {
        const failedSummary = res.failedChapters
          .map((item) => `"${item.title}" (${item.error})`)
          .join('; ')
        setSearchError(
          `Partially completed: ${res.chaptersModified} chapter(s) updated, but ${res.failedChapters.length} chapter(s) failed: ${failedSummary}`
        )
      }
      const refreshed = await window.api.books.search({
        seriesId: selectedSeriesId,
        bookId: selectedBookId,
        query: query.trim(),
        caseSensitive,
        wholeWord,
        includeBible
      })
      setResults(refreshed)
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Book-wide replace failed')
    } finally {
      setReplacing(false)
    }
  }

  const hasBodyMatches = Boolean(
    results?.chapterHits.some(
      (hit) =>
        (hit.bodyMatchCount ?? 0) > 0 || hit.snippets.some((snippet) => snippet.source === 'body')
    )
  )

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={activeBook ? `Search ${activeBook.title}` : 'Search Across Book'}
      description="Search prose, titles, notes, scene beats, and Story Bible entries across your book."
      maxWidthClass="max-w-3xl"
    >
      {!selectedSeriesId || !selectedBookId ? (
        <EmptyState
          title="Select a book first"
          description="Choose a series and book in the sidebar to search across chapters and bible entries."
        />
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            <div className="relative flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-textMuted" />
                <Input
                  autoFocus
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setReplaceMessage(undefined)
                  }}
                  placeholder="Search across all chapters and Story Bible..."
                  className="pl-9"
                  aria-label="Search book query"
                />
              </div>
              <Button
                variant={showReplace ? 'primary' : 'secondary'}
                type="button"
                onClick={() => setShowReplace((current) => !current)}
              >
                <Replace className="mr-2 h-4 w-4" />
                Replace
              </Button>
            </div>

            {showReplace ? (
              <div className="flex flex-wrap gap-2 rounded-2xl border border-border bg-panelAlt p-3">
                <Input
                  value={replacement}
                  onChange={(event) => setReplacement(event.target.value)}
                  placeholder="Replace with..."
                  className="flex-1"
                  aria-label="Replace across book"
                />
                <Button
                  type="button"
                  disabled={!query.trim() || replacing || !hasBodyMatches}
                  onClick={() => void handleReplaceAll()}
                >
                  {replacing ? 'Replacing...' : 'Replace All in Book'}
                </Button>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-4 text-xs text-textMuted">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(event) => setCaseSensitive(event.target.checked)}
                />
                Match case
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={wholeWord}
                  onChange={(event) => setWholeWord(event.target.checked)}
                />
                Whole word
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeBible}
                  onChange={(event) => setIncludeBible(event.target.checked)}
                />
                Include Story Bible
              </label>
              {results ? (
                <span className="ml-auto font-medium text-text">
                  {results.totalMatches} match{results.totalMatches === 1 ? '' : 'es'}
                </span>
              ) : null}
            </div>
          </div>

          {searchError ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger"
            >
              {searchError}
            </div>
          ) : null}

          {replaceMessage ? (
            <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-2 text-sm text-success">
              {replaceMessage}
            </div>
          ) : null}

          {searching ? (
            <div className="py-8 text-center text-sm text-textMuted">Searching manuscript...</div>
          ) : !query.trim() ? (
            <EmptyState
              title="Type to search your book"
              description="Jump directly to any matching scene, note, or Story Bible entry."
            />
          ) : results && results.totalMatches === 0 ? (
            <EmptyState
              title="No matches found"
              description={`No chapters or bible entries matched "${results.query}".`}
            />
          ) : results ? (
            <div className="space-y-4">
              {results.chapterHits.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-textMuted">
                    <BookOpen className="h-3.5 w-3.5" />
                    Chapters ({results.chapterHits.length})
                  </div>
                  {results.chapterHits.map((hit) => (
                    <button
                      key={hit.chapterId}
                      type="button"
                      onClick={() => {
                        setOpen(false)
                        void openChapter(hit.chapterId, { query: results.query, caseSensitive })
                      }}
                      className="w-full rounded-2xl border border-border bg-panelAlt p-4 text-left transition hover:border-accent/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-text">{hit.title}</span>
                        <span className="rounded-full bg-panel px-2.5 py-0.5 text-xs text-textMuted">
                          {hit.matchCount} match{hit.matchCount === 1 ? '' : 'es'}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1.5 text-xs text-textMuted">
                        {hit.snippets.map((snippet, index) => (
                          <div key={index} className="truncate">
                            <span className="mr-1.5 inline-block rounded-md border border-border bg-panel px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-textMuted">
                              {snippet.source}
                            </span>
                            {snippet.before}
                            <mark className="rounded bg-accent/20 px-0.5 font-semibold text-text">
                              {snippet.match}
                            </mark>
                            {snippet.after}
                          </div>
                        ))}
                      </div>
                    </button>
                  ))}
                </section>
              ) : null}

              {results.bibleHits.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-textMuted">
                    <BookText className="h-3.5 w-3.5" />
                    Story Bible ({results.bibleHits.length})
                  </div>
                  {results.bibleHits.map((hit) => (
                    <button
                      key={hit.entryId}
                      type="button"
                      onClick={() => {
                        const fullEntry = allBibleEntries.find((item) => item.id === hit.entryId)
                        if (fullEntry) {
                          openBibleDetail(fullEntry)
                        }
                        setOpen(false)
                      }}
                      className="w-full rounded-2xl border border-border bg-panelAlt p-4 text-left transition hover:border-accent/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-text">{hit.name}</span>
                        <span className="rounded-full bg-panel px-2.5 py-0.5 text-xs text-textMuted">
                          {hit.scope} · {hit.matchCount} match{hit.matchCount === 1 ? '' : 'es'}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1 text-xs text-textMuted">
                        {hit.snippets.map((snippet, index) => (
                          <div key={index} className="truncate">
                            {snippet.before}
                            <mark className="rounded bg-accent/20 px-0.5 font-semibold text-text">
                              {snippet.match}
                            </mark>
                            {snippet.after}
                          </div>
                        ))}
                      </div>
                    </button>
                  ))}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  )
}
