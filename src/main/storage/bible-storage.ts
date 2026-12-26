import { basename } from 'node:path'
import { nanoid } from 'nanoid'
import type { BibleEntry, BibleScope } from '@shared/types'
import {
  ensureDir,
  listJsonFiles,
  listSubdirectories,
  readJson,
  removeFile,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import {
  getBibleEntryPath,
  getBookBibleDir,
  getSeriesBibleCategoryDir,
  getSeriesBibleDir
} from './path-utils'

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

export async function saveBibleEntry(
  storagePath: string,
  entry: BibleEntry,
  options: { force?: boolean } = {}
): Promise<BibleEntry> {
  const lockKey =
    entry.scope === 'series'
      ? getSeriesBibleDir(storagePath, entry.seriesId)
      : getBookBibleDir(storagePath, entry.seriesId, entry.bookId!)

  return withFileLock(lockKey, async () => {
    const incomingId = entry.id?.trim() ?? ''
    const existingPath = incomingId
      ? await findBibleEntryPath(storagePath, entry.scope, entry.seriesId, entry.bookId, incomingId)
      : undefined

    if (existingPath && !options.force && entry.updatedAt) {
      let existingOnDisk: BibleEntry | undefined
      try {
        existingOnDisk = await readJson<BibleEntry>(existingPath)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code !== 'ENOENT' && !(error instanceof SyntaxError)) {
          throw error
        }
      }
      if (existingOnDisk && existingOnDisk.updatedAt && existingOnDisk.updatedAt !== entry.updatedAt) {
        throw new Error(
          `Story Bible entry "${existingOnDisk.name}" was modified in another window. Reload before saving.`
        )
      }
    }

    const nextId = incomingId || nanoid(12)
    const now = new Date().toISOString()

    const nextEntry: BibleEntry = {
      ...entry,
      id: nextId,
      tags: entry.tags ?? [],
      fields: entry.fields ?? [],
      createdAt: entry.createdAt || now,
      updatedAt: now
    }
    const nextPath = getBibleEntryPath(
      storagePath,
      nextEntry.scope,
      nextEntry.seriesId,
      nextEntry.bookId,
      nextEntry.categoryId,
      nextEntry.id
    )

    await ensureDir(
      nextEntry.scope === 'series'
        ? getSeriesBibleCategoryDir(storagePath, nextEntry.seriesId, nextEntry.categoryId)
        : getBookBibleDir(storagePath, nextEntry.seriesId, nextEntry.bookId!)
    )
    // Write the new file atomically first so a crash during category move never loses the entry.
    await writeJsonAtomic(nextPath, nextEntry)

    if (existingPath && existingPath !== nextPath) {
      await removeFile(existingPath)
    }

    return nextEntry
  })
}

export async function deleteBibleEntry(input: {
  storagePath: string
  scope: BibleScope
  seriesId: string
  bookId?: string
  entryId: string
  ifMatches?: (existing: BibleEntry) => boolean
}): Promise<boolean> {
  const entryId = input.entryId?.trim() ?? ''
  if (!entryId) {
    return false
  }

  const lockKey =
    input.scope === 'series'
      ? getSeriesBibleDir(input.storagePath, input.seriesId)
      : getBookBibleDir(input.storagePath, input.seriesId, input.bookId!)

  return withFileLock(lockKey, async () => {
    const existingPath = await findBibleEntryPath(
      input.storagePath,
      input.scope,
      input.seriesId,
      input.bookId,
      entryId
    )
    if (!existingPath) {
      return false
    }

    if (input.ifMatches) {
      let existingOnDisk: BibleEntry | undefined
      try {
        existingOnDisk = await readJson<BibleEntry>(existingPath)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code === 'ENOENT') {
          return false
        }
        throw error
      }
      if (!existingOnDisk || !input.ifMatches(existingOnDisk)) {
        return false
      }
    }

    await removeFile(existingPath)
    return true
  })
}

async function findBibleEntryPath(
  storagePath: string,
  scope: BibleScope,
  seriesId: string,
  bookId: string | undefined,
  entryId: string
): Promise<string | undefined> {
  const trimmedId = entryId.trim()
  if (!trimmedId) {
    return undefined
  }

  const targetFilename = `${trimmedId}.json`
  const files =
    scope === 'series'
      ? await listSeriesBibleFiles(storagePath, seriesId)
      : await listJsonFiles(getBookBibleDir(storagePath, seriesId, bookId!))

  return files.find((filePath) => basename(filePath) === targetFilename)
}

async function listSeriesBibleFiles(storagePath: string, seriesId: string): Promise<string[]> {
  const bibleDir = getSeriesBibleDir(storagePath, seriesId)
  const categoryFolders = await listSubdirectories(bibleDir)
  const files = await Promise.all(
    categoryFolders
      .filter((folder) => !folder.startsWith('.') && !folder.includes('..'))
      .map(async (categoryFolder) => {
        try {
          return await listJsonFiles(getSeriesBibleCategoryDir(storagePath, seriesId, categoryFolder))
        } catch {
          return []
        }
      })
  )
  return files.flat()
}
