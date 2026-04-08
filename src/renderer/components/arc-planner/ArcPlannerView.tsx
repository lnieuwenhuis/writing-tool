import { useEffect, useMemo } from 'react'
import { Button, EmptyState, SectionTitle } from '../common/ui'
import { useAppStore } from '@renderer/stores/use-app-store'

export function ArcPlannerView({ bookId }: { bookId: string }): JSX.Element {
  const books = useAppStore((state) => state.books)
  const bibleEntries = useAppStore((state) => state.bibleEntries)
  const setBibleScope = useAppStore((state) => state.setBibleScope)
  const setBibleCategoryId = useAppStore((state) => state.setBibleCategoryId)
  const openBibleForm = useAppStore((state) => state.openBibleForm)

  const activeBook = books.find((book) => book.id === bookId)
  const arcEntries = useMemo(
    () => bibleEntries.filter((entry) => entry.categoryId === 'arcs' || entry.categoryId === 'plot-points'),
    [bibleEntries]
  )

  useEffect(() => {
    void setBibleScope('book')
  }, [bookId, setBibleScope])

  if (!activeBook) {
    return (
      <div className="flex h-full items-center justify-center px-8">
        <div className="w-full max-w-2xl">
          <EmptyState title="Choose a book" description="Arc planning lives at the book level." />
        </div>
      </div>
    )
  }

  return (
    <div className="panel-scroll h-full px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <SectionTitle
          title={`${activeBook.title} Arc Planner`}
          subtitle="Book-level arcs and plot points live here while the Bible panel stays available on the right."
          actions={
            <Button
              onClick={() => {
                setBibleCategoryId('arcs')
                openBibleForm(null)
              }}
            >
              Add Arc
            </Button>
          }
        />

        {arcEntries.length === 0 ? (
          <EmptyState
            title="No arcs or plot points yet"
            description="Create book bible cards for arcs and plot points, then reference them beside your draft."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {arcEntries.map((entry) => (
              <article key={entry.id} className="rounded-3xl border border-border bg-panel p-5">
                <div className="text-xs uppercase tracking-[0.2em] text-textMuted">
                  {entry.categoryId === 'arcs' ? 'Arc' : 'Plot Point'}
                </div>
                <h2 className="mt-2 text-lg font-semibold text-text">{entry.name}</h2>
                <div className="mt-4 space-y-3">
                  {entry.fields.map((field) => (
                    <div key={field.id}>
                      <div className="text-sm font-medium text-text">{field.label}</div>
                      <div className="mt-1 whitespace-pre-wrap text-sm text-textMuted">
                        {Array.isArray(field.value) ? field.value.join(', ') : field.value}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
