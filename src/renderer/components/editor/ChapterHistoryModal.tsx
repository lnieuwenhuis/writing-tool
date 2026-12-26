import { useEffect, useState } from 'react'
import { BookmarkPlus, Clock, RotateCcw } from 'lucide-react'
import type { ChapterSnapshot, SnapshotReason } from '@shared/types'
import { extractText } from '@shared/utils'
import { useAppStore } from '@renderer/stores/use-app-store'
import { cn } from '@renderer/lib/cn'
import { Button, EmptyState, Input, Modal } from '../common/ui'

const REASON_LABELS: Record<SnapshotReason, string> = {
  auto: 'Auto',
  manual: 'Checkpoint',
  'pre-restore': 'Pre-Restore',
  'pre-sync': 'Pre-Sync',
  'conflict-local': 'Conflict (Local)',
  'conflict-remote': 'Conflict (Disk)'
}

export function ChapterHistoryModal({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}): JSX.Element | null {
  const currentChapter = useAppStore((state) => state.currentChapter)
  const chapterSnapshots = useAppStore((state) => state.chapterSnapshots)
  const loadingSnapshots = useAppStore((state) => state.loadingSnapshots)
  const loadChapterHistory = useAppStore((state) => state.loadChapterHistory)
  const createChapterCheckpoint = useAppStore((state) => state.createChapterCheckpoint)
  const restoreChapterSnapshot = useAppStore((state) => state.restoreChapterSnapshot)

  const [checkpointLabel, setCheckpointLabel] = useState('')
  const [creatingCheckpoint, setCreatingCheckpoint] = useState(false)
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | undefined>()
  const [previewSnapshot, setPreviewSnapshot] = useState<ChapterSnapshot | undefined>()
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const currentChapterId = currentChapter?.id

  useEffect(() => {
    if (open && currentChapterId) {
      void loadChapterHistory(currentChapterId)
    }
  }, [open, currentChapterId, loadChapterHistory])

  useEffect(() => {
    if (!open) {
      setSelectedSnapshotId(undefined)
      setPreviewSnapshot(undefined)
      return
    }

    const stillExists =
      selectedSnapshotId && chapterSnapshots.some((item) => item.id === selectedSnapshotId)
    if (!stillExists) {
      setSelectedSnapshotId(chapterSnapshots[0]?.id)
    }
  }, [open, chapterSnapshots, selectedSnapshotId])

  useEffect(() => {
    if (!open || !currentChapterId || !selectedSnapshotId) {
      setPreviewSnapshot(undefined)
      return
    }

    let cancelled = false
    setLoadingPreview(true)
    void window.api.chapters.history
      .get({
        chapterId: currentChapterId,
        snapshotId: selectedSnapshotId
      })
      .then((snapshot) => {
        if (!cancelled) {
          setPreviewSnapshot(snapshot)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewSnapshot(undefined)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingPreview(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [open, currentChapterId, selectedSnapshotId])

  if (!currentChapter) {
    return null
  }

  const handleCreateCheckpoint = async (): Promise<void> => {
    setCreatingCheckpoint(true)
    try {
      await createChapterCheckpoint(checkpointLabel.trim() || undefined)
      setCheckpointLabel('')
    } finally {
      setCreatingCheckpoint(false)
    }
  }

  const handleRestore = async (): Promise<void> => {
    if (!selectedSnapshotId) {
      return
    }

    setRestoring(true)
    try {
      await restoreChapterSnapshot(selectedSnapshotId)
      onClose()
    } finally {
      setRestoring(false)
    }
  }

  const previewText = previewSnapshot ? extractText(previewSnapshot.chapter.content).trim() : ''
  const wordDelta = previewSnapshot ? previewSnapshot.wordCount - currentChapter.wordCount : 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Version History — ${currentChapter.title}`}
      description="Local snapshots are stored safely in your workspace. Restoring any version automatically creates a Pre-Restore backup of your current draft first."
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex items-center justify-between gap-3">
          <div className="text-xs text-textMuted">
            {previewSnapshot
              ? `${previewSnapshot.wordCount.toLocaleString()} words (${
                  wordDelta === 0
                    ? 'same word count as current'
                    : wordDelta > 0
                      ? `+${wordDelta.toLocaleString()} words vs current`
                      : `${wordDelta.toLocaleString()} words vs current`
                })`
              : 'Select a snapshot to preview or restore.'}
          </div>
          <div className="flex items-center gap-2">
            {previewSnapshot ? (
              <Button type="button" disabled={restoring} onClick={() => void handleRestore()}>
                <RotateCcw className="mr-2 h-4 w-4" />
                {restoring ? 'Restoring...' : 'Restore This Version'}
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void handleCreateCheckpoint()
          }}
        >
          <Input
            value={checkpointLabel}
            onChange={(event) => setCheckpointLabel(event.target.value)}
            placeholder="Optional checkpoint label (e.g., Before ending rewrite)"
            className="min-w-[200px] flex-1"
          />
          <Button type="submit" disabled={creatingCheckpoint}>
            <BookmarkPlus className="mr-2 h-4 w-4" />
            {creatingCheckpoint ? 'Saving...' : 'Save Checkpoint'}
          </Button>
        </form>

        {loadingSnapshots && chapterSnapshots.length === 0 ? (
          <div className="py-8 text-center text-sm text-textMuted">Loading snapshots...</div>
        ) : chapterSnapshots.length === 0 ? (
          <EmptyState
            title="No snapshots yet"
            description="Snapshots are captured automatically as you write and save, or you can save a manual checkpoint above."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
            <div className="max-h-[42vh] space-y-2 overflow-y-auto pr-1">
              {chapterSnapshots.map((snapshot) => (
                <button
                  key={snapshot.id}
                  type="button"
                  onClick={() => setSelectedSnapshotId(snapshot.id)}
                  className={cn(
                    'w-full rounded-2xl border p-3 text-left transition',
                    selectedSnapshotId === snapshot.id
                      ? 'border-accent bg-accentMuted/40'
                      : 'border-border bg-panelAlt hover:border-accent/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-panel px-2 py-0.5 text-[11px] font-medium text-text">
                      {REASON_LABELS[snapshot.reason]}
                    </span>
                    <span className="text-xs text-textMuted">{snapshot.wordCount} words</span>
                  </div>
                  {snapshot.label ? (
                    <div className="mt-1.5 truncate text-sm font-medium text-text">
                      {snapshot.label}
                    </div>
                  ) : null}
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-textMuted">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{new Date(snapshot.createdAt).toLocaleString()}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex max-h-[42vh] min-h-[220px] flex-col rounded-2xl border border-border bg-panelAlt p-4">
              {loadingPreview ? (
                <div className="flex flex-1 items-center justify-center text-sm text-textMuted">
                  Loading preview...
                </div>
              ) : previewSnapshot ? (
                <>
                  <div className="shrink-0 border-b border-border pb-2.5">
                    <div className="text-sm font-semibold text-text">
                      {previewSnapshot.title}
                    </div>
                  </div>
                  <div className="mt-3 min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border bg-bg p-3 text-sm leading-relaxed text-text">
                    {previewText || '(Empty chapter)'}
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-textMuted">
                  Select a snapshot to preview.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
