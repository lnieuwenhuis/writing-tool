import { nanoid } from 'nanoid'
import type { BibleEntry, BibleScope } from '@shared/types'
import { ensureDir, listDirectoryEntries, listJsonFiles, readJson, removeFile, writeJsonAtomic } from './storage-engine'
import { getBibleEntryPath, getBookBibleDir, getSeriesBibleDir } from './path-utils'

export async function listBibleEntries(input: {
  storagePath: string
  scope: BibleScope
  seriesId: string
  bookId?: string
}): Promise<BibleEntry[]> {
  const files =
    input.scope === 'series'
      ? await listSeriesBibleFiles(input.storagePath, input.seriesId)
      : await listJsonFiles(getBookBibleDir(input.storagePath, input.seriesId, input.bookId!))

  const entries = await Promise.all(
    files.map(async (filePath) => {
      try {
        return await readJson<BibleEntry>(filePath)
      } catch {
        return undefined
      }
    })
  )

  return entries
    .filter((entry): entry is BibleEntry => Boolean(entry))
    .sort((left, right) => left.name.localeCompare(right.name))
}

export async function saveBibleEntry(storagePath: string, entry: BibleEntry): Promise<BibleEntry> {
  const existingPath = await findBibleEntryPath(storagePath, entry.scope, entry.seriesId, entry.bookId, entry.id)
  const nextEntry: BibleEntry = {
    ...entry,
    id: entry.id || nanoid(12),
    tags: entry.tags ?? [],
    fields: entry.fields ?? [],
    createdAt: entry.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
  const nextPath = getBibleEntryPath(
    storagePath,
    nextEntry.scope,
    nextEntry.seriesId,
    nextEntry.bookId,
    nextEntry.categoryId,
    nextEntry.id
  )

  if (existingPath && existingPath !== nextPath) {
    await removeFile(existingPath)
  }

  await ensureDir(nextEntry.scope === 'series' ? `${getSeriesBibleDir(storagePath, nextEntry.seriesId)}/${nextEntry.categoryId}` : getBookBibleDir(storagePath, nextEntry.seriesId, nextEntry.bookId!))
  await writeJsonAtomic(nextPath, nextEntry)
  return nextEntry
}

export async function deleteBibleEntry(input: {
  storagePath: string
  scope: BibleScope
  seriesId: string
  bookId?: string
  entryId: string
}): Promise<void> {
  const existingPath = await findBibleEntryPath(
    input.storagePath,
    input.scope,
    input.seriesId,
    input.bookId,
    input.entryId
  )
  if (existingPath) {
    await removeFile(existingPath)
  }
}

async function findBibleEntryPath(
  storagePath: string,
  scope: BibleScope,
  seriesId: string,
  bookId: string | undefined,
  entryId: string
): Promise<string | undefined> {
  const files =
    scope === 'series'
      ? await listSeriesBibleFiles(storagePath, seriesId)
      : await listJsonFiles(getBookBibleDir(storagePath, seriesId, bookId!))

  return files.find((filePath) => filePath.endsWith(`${entryId}.json`))
}

async function listSeriesBibleFiles(storagePath: string, seriesId: string): Promise<string[]> {
  const bibleDir = getSeriesBibleDir(storagePath, seriesId)
  const categoryFolders = await listDirectoryEntries(bibleDir)
  const files = await Promise.all(
    categoryFolders.map((categoryFolder) => listJsonFiles(`${bibleDir}/${categoryFolder}`))
  )
  return files.flat()
}
