import type { AppSettings, BibleEntry, GoogleImportSummary } from '@shared/types'
import { extractText } from '@shared/utils'
import { hasNodeType } from '@shared/editor/rich-text-extensions'
import { listBibleEntries, saveBibleEntry, deleteBibleEntry } from '../storage/bible-storage'
import {
  getChapter,
  listChapters,
  saveChapterWithConflictCheck
} from '../storage/chapter-storage'
import { listBooks } from '../storage/book-storage'
import { listSeries } from '../storage/series-storage'
import { readExternalJson } from '../storage/storage-engine'
import { createChapterSnapshot } from '../storage/version-history'
import { isGdocPathWithinLibrary } from '../security/url-validation'
import {
  GOOGLE_DOC_MTIME_PREFIX,
  GOOGLE_DOC_REV_PREFIX,
  GOOGLE_IMPORT_PENDING_MARKER
} from './chapter-export'
import { DriveClient } from './drive-client'
import { htmlToTipTap } from './docs-converter'
import { htmlToStructuredText } from './html-import'
import { buildConnectedOAuthClient, type GoogleEndpointsConfig } from './oauth'
import { parseBibleMarkdown } from './bible-parser'

const HTML_FIDELITY_MARKER = '[google-import-html-v2]'

export async function syncImportedGoogleDocs(
  storagePath: string,
  settings: AppSettings,
  options: { endpoints?: GoogleEndpointsConfig } = {}
): Promise<GoogleImportSummary> {
  const googleAuth = settings.googleAuth
  if (!googleAuth?.connected || !googleAuth.clientId) {
    throw new Error('Google Docs sync requires a connected Google account')
  }

  const oauthClient = await buildConnectedOAuthClient(storagePath, googleAuth, options)
  const driveClient = new DriveClient(oauthClient, { rootUrl: options.endpoints?.apiRootUrl })
  const summary: GoogleImportSummary = {
    chaptersImported: 0,
    bibleEntriesUpserted: 0,
    bibleEntriesRemoved: 0,
    warnings: []
  }

  const seriesList = await listSeries(storagePath)
  for (const series of seriesList) {
    const books = await listBooks(storagePath, series.id)

    for (const book of books) {
      const chapters = await listChapters(storagePath, series.id, book.id)
      for (const chapter of chapters) {
        if (!chapter.notes) {
          continue
        }

        const sourcePath = extractSourcePathFromChapterNotes(chapter.notes)
        if (!sourcePath || !sourcePath.toLowerCase().endsWith('.gdoc')) {
          continue
        }

        if (!isGdocPathWithinLibrary(storagePath, sourcePath)) {
          summary.warnings?.push(
            `Skipped chapter "${chapter.title}": .gdoc source path is outside the workspace library`
          )
          continue
        }

        const pointer = await readGoogleDocPointer(storagePath, sourcePath)
        if (!pointer.docId) {
          continue
        }

        try {
          // Fetch remote metadata BEFORE exporting HTML and verify it did not change mid-download,
          // so we never pair older HTML with a newer revision baseline.
          const remoteMetaBefore = await driveClient.getFileMetadata(pointer.docId)
          const html = await driveClient.exportDocAs(pointer.docId, 'text/html')
          const remoteMetaAfter = await driveClient.getFileMetadata(pointer.docId)
          if (
            (remoteMetaBefore.headRevisionId &&
              remoteMetaAfter.headRevisionId &&
              remoteMetaBefore.headRevisionId !== remoteMetaAfter.headRevisionId) ||
            (!remoteMetaBefore.headRevisionId &&
              remoteMetaBefore.modifiedTime &&
              remoteMetaAfter.modifiedTime &&
              remoteMetaBefore.modifiedTime !== remoteMetaAfter.modifiedTime)
          ) {
            summary.warnings?.push(
              `Skipped importing chapter "${chapter.title}" because the remote Google Doc changed while downloading. Retry sync.`
            )
            continue
          }
          const remoteMeta = remoteMetaBefore
          // Re-read the latest chapter from disk after the network export so concurrent local edits aren't lost.
          const latestChapter = await getChapter(storagePath, series.id, book.id, chapter.id)
          if (!shouldImportChapterContent(latestChapter, html)) {
            continue
          }

          await createChapterSnapshot(storagePath, latestChapter, 'pre-sync', {
            label: 'Before Google Docs import'
          })

          // Use conflict-checked save so a local edit committed between getChapter and write is never silently overwritten.
          const saveOutcome = await saveChapterWithConflictCheck(storagePath, {
            chapter: {
              ...latestChapter,
              content: htmlToTipTap(html),
              notes: updateImportMarkers(latestChapter.notes ?? chapter.notes, remoteMeta)
            },
            expectedRevision: latestChapter.revision,
            expectedUpdatedAt: latestChapter.updatedAt,
            expectedContentHash: latestChapter.contentHash,
            force: false
          })

          if (!saveOutcome.saveResult.ok) {
            summary.warnings?.push(
              `Skipped importing chapter "${chapter.title}" because it was edited locally during sync. Both versions were saved to Version History.`
            )
            continue
          }

          summary.chaptersImported += 1
        } catch (error) {
          summary.warnings?.push(
            `Failed to import chapter "${chapter.title}": ${
              error instanceof Error ? error.message : String(error)
            }`
          )
        }
      }
    }

    const seriesBibleEntries = await listBibleEntries({
      storagePath,
      scope: 'series',
      seriesId: series.id
    })
    const nextSeriesSummary = await syncBibleScope({
      storagePath,
      driveClient,
      scope: 'series',
      seriesId: series.id,
      bibleEntries: seriesBibleEntries
    })
    summary.bibleEntriesUpserted += nextSeriesSummary.bibleEntriesUpserted
    summary.bibleEntriesRemoved += nextSeriesSummary.bibleEntriesRemoved
    summary.warnings?.push(...nextSeriesSummary.warnings)

    for (const book of books) {
      const bookBibleEntries = await listBibleEntries({
        storagePath,
        scope: 'book',
        seriesId: series.id,
        bookId: book.id
      })
      const nextBookSummary = await syncBibleScope({
        storagePath,
        driveClient,
        scope: 'book',
        seriesId: series.id,
        bookId: book.id,
        bibleEntries: bookBibleEntries
      })
      summary.bibleEntriesUpserted += nextBookSummary.bibleEntriesUpserted
      summary.bibleEntriesRemoved += nextBookSummary.bibleEntriesRemoved
      summary.warnings?.push(...nextBookSummary.warnings)
    }
  }

  return summary
}

async function syncBibleScope(input: {
  storagePath: string
  driveClient: DriveClient
  scope: 'series' | 'book'
  seriesId: string
  bookId?: string
  bibleEntries: BibleEntry[]
}): Promise<{
  bibleEntriesUpserted: number
  bibleEntriesRemoved: number
  warnings: string[]
}> {
  const pointerEntries = input.bibleEntries.filter(
    (entry) =>
      entry.tags.includes('imported') &&
      entry.tags.includes('google-doc') &&
      !entry.tags.includes('parsed-doc')
  )
  let upserted = 0
  let removed = 0
  const warnings: string[] = []

  for (const pointerEntry of pointerEntries) {
    const sourcePath = extractSourcePathFromFields(pointerEntry.fields)
    if (!sourcePath || !sourcePath.toLowerCase().endsWith('.gdoc')) {
      continue
    }

    if (!isGdocPathWithinLibrary(input.storagePath, sourcePath)) {
      warnings.push(
        `Skipped bible "${pointerEntry.name}": .gdoc source path is outside the workspace library`
      )
      continue
    }

    const pointer = await readGoogleDocPointer(input.storagePath, sourcePath)
    if (!pointer.docId) {
      continue
    }

    try {
      const html = await input.driveClient.exportDocAs(pointer.docId, 'text/html')
      if (!html.trim()) {
        continue
      }

      const markdown = htmlToStructuredText(html)
      if (!markdown.trim()) {
        warnings.push(
          `Skipped updating bible "${pointerEntry.name}": exported document produced no entries; existing local entries were preserved.`
        )
        continue
      }

      const parsedEntries = parseBibleMarkdown({
        markdown,
        scope: input.scope,
        seriesId: input.seriesId,
        bookId: input.bookId,
        sourceDocId: pointer.docId,
        sourceName: pointerEntry.name
      })

      // Never wipe previously parsed Bible entries when an exported doc parses to zero entries
      // or only produces empty fallback content.
      const hasRealContent = parsedEntries.some((entry) =>
        entry.fields.some((field) =>
          Array.isArray(field.value)
            ? field.value.some((v) => v.trim().length > 0)
            : field.value.trim().length > 0
        )
      )
      if (parsedEntries.length === 0 || !hasRealContent) {
        warnings.push(
          `Skipped updating bible "${pointerEntry.name}": exported document produced no entries; existing local entries were preserved.`
        )
        continue
      }

      // Re-read latest Bible entries AFTER network export so concurrent local edits aren't overwritten.
      const freshBibleEntries = await listBibleEntries({
        storagePath: input.storagePath,
        scope: input.scope,
        seriesId: input.seriesId,
        bookId: input.bookId
      })
      const freshById = new Map(freshBibleEntries.map((entry) => [entry.id, entry]))
      const nextIds = new Set(parsedEntries.map((entry) => entry.id))

      for (const parsedEntry of parsedEntries) {
        const prior = freshById.get(parsedEntry.id)
        const parsedFieldLabels = new Set(parsedEntry.fields.map((field) => field.label.toLowerCase()))
        const preservedLocalFields = (prior?.fields ?? []).filter(
          (field) => !parsedFieldLabels.has(field.label.toLowerCase())
        )
        const mergedTags = Array.from(new Set([...(prior?.tags ?? []), ...parsedEntry.tags]))

        try {
          await saveBibleEntry(input.storagePath, {
            ...parsedEntry,
            // Preserve local-only arc chapter plans and custom fields added inside WritingTool.
            arcChapters: prior?.arcChapters,
            fields: [...parsedEntry.fields, ...preservedLocalFields],
            tags: mergedTags,
            createdAt: prior?.createdAt ?? new Date().toISOString(),
            updatedAt: prior?.updatedAt ?? ''
          })
          upserted += 1
        } catch (entryError) {
          warnings.push(
            `Skipped updating bible entry "${parsedEntry.name}": ${
              entryError instanceof Error ? entryError.message : String(entryError)
            }`
          )
        }
      }

      const staleEntries = freshBibleEntries.filter(
        (entry) =>
          entry.tags.includes('parsed-doc') &&
          entry.tags.includes(`source-doc-id:${pointer.docId}`) &&
          !nextIds.has(entry.id)
      )

      for (const staleEntry of staleEntries) {
        const hasLocalArcPlans = Boolean(staleEntry.arcChapters && staleEntry.arcChapters.length > 0)
        if (hasLocalArcPlans) {
          // Never delete a renamed/removed remote entry if the writer attached local arc plans to it;
          // detach it from parsed-doc tracking so it remains preserved locally.
          await saveBibleEntry(input.storagePath, {
            ...staleEntry,
            tags: staleEntry.tags.filter(
              (tag) => tag !== 'parsed-doc' && !tag.startsWith('source-doc-id:')
            )
          }).catch(() => undefined)
          warnings.push(
            `Preserved local Story Bible entry "${staleEntry.name}" because it contains local arc chapter plans.`
          )
          continue
        }

        // Revalidate under the Bible directory lock before deleting so any concurrent edit or newly added
        // local arc plan is never destroyed between listing and deletion.
        const deleted = await deleteBibleEntry({
          storagePath: input.storagePath,
          scope: input.scope,
          seriesId: input.seriesId,
          bookId: input.bookId,
          entryId: staleEntry.id,
          ifMatches: (currentOnDisk) =>
            currentOnDisk.updatedAt === staleEntry.updatedAt &&
            !(currentOnDisk.arcChapters && currentOnDisk.arcChapters.length > 0)
        })
        if (deleted) {
          removed += 1
        } else {
          warnings.push(
            `Skipped removing Story Bible entry "${staleEntry.name}" because it changed locally during sync.`
          )
        }
      }
    } catch (error) {
      warnings.push(
        `Failed to sync bible "${pointerEntry.name}": ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  return {
    bibleEntriesUpserted: upserted,
    bibleEntriesRemoved: removed,
    warnings
  }
}

function extractSourcePathFromChapterNotes(notes: string): string | undefined {
  const match = notes.match(/^Path:\s+(.+)$/m)
  return match?.[1]?.trim()
}

function extractSourcePathFromFields(fields: BibleEntry['fields']): string | undefined {
  const field = fields.find((entry) => entry.label === 'Source File')
  return typeof field?.value === 'string' ? field.value : undefined
}

async function readGoogleDocPointer(
  storagePath: string,
  filePath: string
): Promise<{
  docId?: string
  resourceKey?: string
}> {
  if (!isGdocPathWithinLibrary(storagePath, filePath)) {
    return {}
  }

  try {
    const pointer = await readExternalJson<{
      doc_id?: string
      resource_key?: string
    }>(filePath)

    return {
      docId: pointer.doc_id,
      resourceKey: pointer.resource_key
    }
  } catch {
    return {}
  }
}

function shouldImportChapterContent(
  chapter: Awaited<ReturnType<typeof listChapters>>[number],
  html: string
): boolean {
  if (!html.trim()) {
    return false
  }

  if (!extractText(chapter.content).trim()) {
    return true
  }

  const isImportedChapter = chapter.notes?.includes('Imported source:')
  if (!isImportedChapter || chapter.notes?.includes(HTML_FIDELITY_MARKER)) {
    return false
  }

  const sourceContainsTable = /<table[\s>]/i.test(html)
  return sourceContainsTable && !hasNodeType(chapter.content, 'table')
}

function updateImportMarkers(
  notes: string,
  remoteMeta?: { headRevisionId?: string; modifiedTime?: string }
): string {
  const lines = notes
    .split('\n')
    .filter(
      (line) =>
        line.trim() !== GOOGLE_IMPORT_PENDING_MARKER &&
        !line.trim().startsWith(GOOGLE_DOC_REV_PREFIX) &&
        !line.trim().startsWith(GOOGLE_DOC_MTIME_PREFIX)
    )

  if (!lines.some((line) => line.includes(HTML_FIDELITY_MARKER))) {
    lines.push(HTML_FIDELITY_MARKER)
  }
  if (remoteMeta?.headRevisionId) {
    lines.push(`${GOOGLE_DOC_REV_PREFIX}${remoteMeta.headRevisionId}]`)
  }
  if (remoteMeta?.modifiedTime) {
    lines.push(`${GOOGLE_DOC_MTIME_PREFIX}${remoteMeta.modifiedTime}]`)
  }

  return lines.join('\n')
}
