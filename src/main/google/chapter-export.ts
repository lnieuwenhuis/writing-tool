import type { AppSettings, Chapter, ChapterSummary } from '@shared/types'
import { extractText } from '@shared/utils'
import type { JSONContent } from '@tiptap/core'
import type { docs_v1 } from 'googleapis'
import { isGdocPathWithinLibrary } from '../security/url-validation'
import { DriveClient } from './drive-client'
import { DocsClient } from './docs-client'
import { tipTapToGoogleDocsHtml } from './docs-converter'
import { buildConnectedOAuthClient, type GoogleEndpointsConfig } from './oauth'
import { patchChapterNotes } from '../storage/chapter-storage'
import { readExternalJson } from '../storage/storage-engine'

const REQUIRED_EXPORT_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/documents'
] as const

export const GOOGLE_IMPORT_PENDING_MARKER = '[google-import-pending]'
export const GOOGLE_DOC_REV_PREFIX = '[google-doc-rev:'
export const GOOGLE_DOC_MTIME_PREFIX = '[google-doc-mtime:'

const reportedExportWarnings = new Set<string>()

export interface GoogleExportOutcome {
  exported: boolean
  updatedSummary?: ChapterSummary
}

export async function exportChapterToSourceGoogleDoc(
  storagePath: string,
  chapter: Chapter,
  settings: AppSettings,
  options: { endpoints?: GoogleEndpointsConfig } = {}
): Promise<GoogleExportOutcome> {
  const googleAuth = settings.googleAuth
  if (!googleAuth?.connected || !googleAuth.clientId) {
    return { exported: false }
  }

  const sourcePath = extractSourcePathFromChapterNotes(chapter.notes)
  if (!sourcePath || !isGdocPathWithinLibrary(storagePath, sourcePath)) {
    return { exported: false }
  }

  // Never overwrite an original Google Doc from an unimported placeholder or an empty draft.
  if (chapter.notes?.includes(GOOGLE_IMPORT_PENDING_MARKER)) {
    return { exported: false }
  }
  if (!extractText(chapter.content).trim()) {
    return { exported: false }
  }

  if (!hasRequiredExportScopes(googleAuth.grantedScopes)) {
    warnExportOnce(
      'missing-export-scopes',
      'Google export skipped. Disconnect and reconnect in Settings > Google Docs to grant full Drive + Docs access for existing source documents.'
    )
    return { exported: false }
  }

  const pointer = await readGoogleDocPointer(storagePath, sourcePath)
  if (!pointer.docId) {
    return { exported: false }
  }

  const oauthClient = await buildConnectedOAuthClient(storagePath, googleAuth, options)
  const driveClient = new DriveClient(oauthClient, { rootUrl: options.endpoints?.apiRootUrl })
  const docsClient = new DocsClient(oauthClient, { rootUrl: options.endpoints?.apiRootUrl })

  // Require both a recorded synced baseline and non-empty remote metadata so we never
  // blindly overwrite an unverified document or a collaborator's Google Docs edits.
  const expectedRemoteRev = extractMarkerValue(chapter.notes, GOOGLE_DOC_REV_PREFIX)
  const expectedRemoteMtime = extractMarkerValue(chapter.notes, GOOGLE_DOC_MTIME_PREFIX)
  if (!expectedRemoteRev && !expectedRemoteMtime) {
    warnExportOnce(
      `missing-baseline:${pointer.docId}`,
      'Google export skipped because this chapter has no synced remote revision baseline. Run Sync Imported Docs first.'
    )
    return { exported: false }
  }

  const remoteMeta = await driveClient.getFileMetadata(pointer.docId)
  if (!remoteMeta.headRevisionId && !remoteMeta.modifiedTime) {
    throw new Error(
      'Remote Google Doc metadata was incomplete. Export aborted to avoid overwriting collaborator edits.'
    )
  }

  const revChanged = Boolean(expectedRemoteRev) && remoteMeta.headRevisionId !== expectedRemoteRev
  const mtimeChanged =
    !expectedRemoteRev &&
    Boolean(expectedRemoteMtime) &&
    remoteMeta.modifiedTime !== expectedRemoteMtime
  if (revChanged || mtimeChanged) {
    throw new Error(
      'Remote Google Doc was modified since your last sync. Export aborted to avoid overwriting collaborator edits.'
    )
  }

  const html = wrapHtmlDocument(tipTapToGoogleDocsHtml(chapter.content))

  let updatedRemoteMeta: { modifiedTime?: string; headRevisionId?: string } | undefined
  try {
    updatedRemoteMeta = await driveClient.updateDoc(pointer.docId, html)
  } catch (error) {
    if (isFileWritePermissionError(error)) {
      warnExportOnce(
        `drive-write:${pointer.docId}`,
        'Google export skipped because this token cannot overwrite the source document. Disconnect and reconnect in Settings > Google Docs, then approve full Drive access.',
        error
      )
      return { exported: false }
    }

    throw error
  }

  let styleUpdateResult: {
    styled: boolean
    verifiedPreStyleBaseline?: boolean
    postStyleDocsRevisionId?: string
  } = { styled: false }
  try {
    styleUpdateResult = await syncTableBackgroundColors(
      pointer.docId,
      chapter.content,
      docsClient,
      driveClient,
      updatedRemoteMeta
    )
  } catch (error) {
    if (isDocsPermissionError(error)) {
      warnExportOnce(
        `docs-style:${pointer.docId}`,
        'Chapter text exported, but table background colors could not be patched in Google Docs. Enable the Google Docs API and reconnect in Settings > Google Docs.',
        error
      )
    } else {
      throw error
    }
  }

  // Persist the baseline produced strictly by our own write:
  // - If no Docs batchUpdate ran, use the revision returned directly by our Drive upload.
  // - If Docs batchUpdate ran, ONLY accept the post-style Drive metadata when we verified an
  //   uninterrupted Drive headRevisionId chain across upload -> Docs read -> Docs batchUpdate -> final read.
  let baselineMeta = styleUpdateResult.styled ? undefined : updatedRemoteMeta
  if (
    styleUpdateResult.styled &&
    styleUpdateResult.verifiedPreStyleBaseline &&
    styleUpdateResult.postStyleDocsRevisionId
  ) {
    const candidateDriveMeta = await driveClient.getFileMetadata(pointer.docId).catch(() => undefined)
    const verifyDoc = await docsClient.getDocument(pointer.docId).catch(() => undefined)
    if (
      candidateDriveMeta &&
      verifyDoc?.revisionId &&
      verifyDoc.revisionId === styleUpdateResult.postStyleDocsRevisionId
    ) {
      baselineMeta = candidateDriveMeta
    }
  }

  let updatedSummary: ChapterSummary | undefined
  if (baselineMeta?.headRevisionId || baselineMeta?.modifiedTime) {
    updatedSummary = await patchChapterNotes(storagePath, {
      seriesId: chapter.seriesId,
      bookId: chapter.bookId,
      chapterId: chapter.id,
      transformNotes: (notes) => replaceRemoteBaselineMarkers(notes ?? '', baselineMeta!)
    }).catch(() => undefined)
  }

  return { exported: true, updatedSummary }
}

function extractSourcePathFromChapterNotes(notes: string | undefined): string | undefined {
  const match = notes?.match(/^Path:\s+(.+)$/m)
  return match?.[1]?.trim()
}

function extractMarkerValue(notes: string | undefined, prefix: string): string | undefined {
  if (!notes) {
    return undefined
  }
  const start = notes.indexOf(prefix)
  if (start === -1) {
    return undefined
  }
  const valueStart = start + prefix.length
  const end = notes.indexOf(']', valueStart)
  if (end === -1) {
    return undefined
  }
  return notes.slice(valueStart, end).trim() || undefined
}

function replaceRemoteBaselineMarkers(
  notes: string,
  meta: { headRevisionId?: string; modifiedTime?: string }
): string {
  const lines = notes
    .split('\n')
    .filter(
      (line) =>
        !line.trim().startsWith(GOOGLE_DOC_REV_PREFIX) &&
        !line.trim().startsWith(GOOGLE_DOC_MTIME_PREFIX)
    )
  if (meta.headRevisionId) {
    lines.push(`${GOOGLE_DOC_REV_PREFIX}${meta.headRevisionId}]`)
  }
  if (meta.modifiedTime) {
    lines.push(`${GOOGLE_DOC_MTIME_PREFIX}${meta.modifiedTime}]`)
  }
  return lines.join('\n')
}

async function readGoogleDocPointer(
  storagePath: string,
  filePath: string
): Promise<{
  docId?: string
}> {
  if (!isGdocPathWithinLibrary(storagePath, filePath)) {
    return {}
  }

  try {
    const pointer = await readExternalJson<{
      doc_id?: string
    }>(filePath)

    return {
      docId: pointer.doc_id
    }
  } catch {
    return {}
  }
}

function wrapHtmlDocument(bodyHtml: string): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    ${bodyHtml}
  </body>
</html>`
}

type TableFillPatch = {
  tableIndex: number
  rowIndex: number
  columnIndex: number
  exportColumnIndex: number
  rowSpan: number
  columnSpan: number
  color: docs_v1.Schema$OptionalColor
}

async function syncTableBackgroundColors(
  documentId: string,
  content: JSONContent,
  docsClient: DocsClient,
  driveClient: DriveClient,
  expectedPostUploadMeta?: { headRevisionId?: string; modifiedTime?: string }
): Promise<{
  styled: boolean
  verifiedPreStyleBaseline?: boolean
  postStyleDocsRevisionId?: string
}> {
  const fillPatches = collectTableFillPatches(content)
  if (fillPatches.length === 0) {
    return { styled: false }
  }

  const { tableStartIndexes, revisionId } = await waitForDocumentTableStartIndexes(
    docsClient,
    documentId,
    highestTableIndex(fillPatches) + 1
  )
  if (tableStartIndexes.length === 0) {
    return { styled: false }
  }

  // Strictly verify Drive headRevisionId (and re-read Docs revisionId) to prove no collaborator
  // edited the document between Drive upload and our Docs read before styling.
  let verifiedPreStyleBaseline = false
  if (expectedPostUploadMeta?.headRevisionId) {
    const preStyleDriveMeta = await driveClient.getFileMetadata(documentId)
    if (preStyleDriveMeta.headRevisionId !== expectedPostUploadMeta.headRevisionId) {
      throw new Error(
        'Remote Google Doc was modified by another editor before table styling could be applied.'
      )
    }
    const postCheckDoc = await docsClient.getDocument(documentId)
    if (!revisionId || postCheckDoc.revisionId !== revisionId) {
      throw new Error(
        'Remote Google Doc revision changed while preparing table styling.'
      )
    }
    verifiedPreStyleBaseline = true
  } else if (expectedPostUploadMeta?.modifiedTime) {
    const preStyleDriveMeta = await driveClient.getFileMetadata(documentId)
    if (preStyleDriveMeta.modifiedTime !== expectedPostUploadMeta.modifiedTime) {
      throw new Error(
        'Remote Google Doc was modified by another editor before table styling could be applied.'
      )
    }
  }

  const requests = fillPatches.reduce<docs_v1.Schema$Request[]>((result, patch) => {
    const tableStartIndex = tableStartIndexes[patch.tableIndex]
    if (typeof tableStartIndex !== 'number') {
      return result
    }

    result.push({
      updateTableCellStyle: {
        tableCellStyle: {
          backgroundColor: patch.color,
          borderTop: createBlackBorder(),
          borderRight: createBlackBorder(),
          borderBottom: createBlackBorder(),
          borderLeft: createBlackBorder()
        },
        fields: 'backgroundColor,borderTop,borderRight,borderBottom,borderLeft',
        tableRange: {
          tableCellLocation: {
            tableStartLocation: {
              index: tableStartIndex
            },
            rowIndex: patch.rowIndex,
            columnIndex: patch.exportColumnIndex
          },
          rowSpan: patch.rowSpan,
          columnSpan: patch.columnSpan
        }
      }
    })

    return result
  }, [])

  if (requests.length === 0) {
    return { styled: false }
  }

  const batchResult = await docsClient.batchUpdate(
    documentId,
    requests,
    revisionId ? { requiredRevisionId: revisionId } : undefined
  )
  return {
    styled: true,
    verifiedPreStyleBaseline,
    postStyleDocsRevisionId: batchResult.requiredRevisionId
  }
}

async function waitForDocumentTableStartIndexes(
  docsClient: DocsClient,
  documentId: string,
  expectedTableCount: number
): Promise<{ tableStartIndexes: number[]; revisionId?: string }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) {
      await delay(400)
    }

    const document = await docsClient.getDocument(documentId)
    const tableStartIndexes = collectDocumentTableStartIndexes(document)
    if (tableStartIndexes.length >= expectedTableCount) {
      return { tableStartIndexes, revisionId: document.revisionId ?? undefined }
    }
  }

  const document = await docsClient.getDocument(documentId)
  return {
    tableStartIndexes: collectDocumentTableStartIndexes(document),
    revisionId: document.revisionId ?? undefined
  }
}

function collectDocumentTableStartIndexes(document: docs_v1.Schema$Document): number[] {
  return (document.body?.content ?? [])
    .filter((element) => element.table && typeof element.startIndex === 'number')
    .map((element) => element.startIndex as number)
}

function collectTableFillPatches(content: JSONContent): TableFillPatch[] {
  const tables: JSONContent[] = []
  collectNodesByType(content, 'table', tables)

  return tables.flatMap((tableNode, tableIndex) => {
    const tableCells = countTableCells(tableNode)
    const exportColumnOffset = tableCells === 1 ? 1 : 0

    return (tableNode.content ?? []).flatMap((rowNode, rowIndex) => {
      return (rowNode.content ?? []).flatMap((cellNode, columnIndex) => {
        const backgroundColor = parseBackgroundColor(asStyleString(cellNode.attrs?.style))
        if (!backgroundColor) {
          return []
        }

        return [
          {
            tableIndex,
            rowIndex,
            columnIndex,
            exportColumnIndex: columnIndex + exportColumnOffset,
            rowSpan: toPositiveInteger(cellNode.attrs?.rowspan),
            columnSpan: toPositiveInteger(cellNode.attrs?.colspan),
            color: hexToOptionalColor(backgroundColor)
          }
        ]
      })
    })
  })
}

function collectNodesByType(node: JSONContent | undefined, type: string, output: JSONContent[]): void {
  if (!node) {
    return
  }

  if (node.type === type) {
    output.push(node)
  }

  for (const child of node.content ?? []) {
    collectNodesByType(child, type, output)
  }
}

function highestTableIndex(patches: TableFillPatch[]): number {
  return patches.reduce((max, patch) => Math.max(max, patch.tableIndex), -1)
}

function countTableCells(tableNode: JSONContent): number {
  return (tableNode.content ?? []).reduce((total, rowNode) => total + (rowNode.content?.length ?? 0), 0)
}

function asStyleString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function parseBackgroundColor(style: string | undefined): string | undefined {
  if (!style) {
    return undefined
  }

  for (const declaration of style.split(';')) {
    const [rawName, ...rawValueParts] = declaration.split(':')
    if (!rawName || rawValueParts.length === 0) {
      continue
    }

    if (rawName.trim().toLowerCase() === 'background-color') {
      return normalizeHexColor(rawValueParts.join(':').trim())
    }
  }

  return undefined
}

function normalizeHexColor(value: string | undefined): string | undefined {
  if (!value) {
    return undefined
  }

  const normalized = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(normalized)) {
    return normalized.toUpperCase()
  }

  const shortHexMatch = normalized.match(/^#([0-9a-f]{3})$/i)
  if (!shortHexMatch) {
    return undefined
  }

  return `#${shortHexMatch[1]
    .split('')
    .map((character) => `${character}${character}`)
    .join('')
    .toUpperCase()}`
}

function hexToOptionalColor(hexColor: string): docs_v1.Schema$OptionalColor {
  const red = Number.parseInt(hexColor.slice(1, 3), 16) / 255
  const green = Number.parseInt(hexColor.slice(3, 5), 16) / 255
  const blue = Number.parseInt(hexColor.slice(5, 7), 16) / 255

  return {
    color: {
      rgbColor: {
        red,
        green,
        blue
      }
    }
  }
}

function createBlackBorder(): docs_v1.Schema$TableCellBorder {
  return {
    color: hexToOptionalColor('#000000'),
    width: {
      magnitude: 1,
      unit: 'PT'
    },
    dashStyle: 'SOLID'
  }
}

function toPositiveInteger(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function hasRequiredExportScopes(grantedScopes: string[] | undefined): boolean {
  if (!grantedScopes || grantedScopes.length === 0) {
    return false
  }

  const grantedScopeSet = new Set(grantedScopes)
  return REQUIRED_EXPORT_SCOPES.every((scope) => grantedScopeSet.has(scope))
}

function isFileWritePermissionError(error: unknown): boolean {
  const code = readErrorCode(error)
  const message = readErrorMessage(error)

  return (
    code === 403 &&
    (message.includes('has not granted the app') ||
      message.includes('insufficient file permissions') ||
      message.includes('write access to the file'))
  )
}

function isDocsPermissionError(error: unknown): boolean {
  const code = readErrorCode(error)
  const message = readErrorMessage(error)

  return (
    code === 403 &&
    (message.includes('Google Docs API has not been used') ||
      message.includes('permission') ||
      message.includes('insufficient authentication scopes'))
  )
}

function readErrorCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined
  }

  const maybeCode = (error as { code?: unknown }).code
  return typeof maybeCode === 'number' ? maybeCode : undefined
}

function readErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.toLowerCase()
  }

  if (typeof error === 'string') {
    return error.toLowerCase()
  }

  return ''
}

function warnExportOnce(key: string, message: string, error?: unknown): void {
  if (reportedExportWarnings.has(key)) {
    return
  }

  reportedExportWarnings.add(key)

  if (error) {
    console.warn(message, formatErrorCause(error))
    return
  }

  console.warn(message)
}

function formatErrorCause(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }

  return String(error)
}
