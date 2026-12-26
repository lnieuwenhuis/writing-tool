import { nanoid } from 'nanoid'
import { DEFAULT_SERIES_BIBLE_CATEGORIES } from '@shared/types'
import type { Series, SeriesInput } from '@shared/types'
import {
  ensureDir,
  listSubdirectories,
  readJson,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import { getSeriesDir, getSeriesFilePath, getSeriesRoot } from './path-utils'

export async function listSeries(storagePath: string): Promise<Series[]> {
  const seriesRoot = getSeriesRoot(storagePath)
  const seriesIds = await listSubdirectories(seriesRoot)
  const seriesEntries = await Promise.all(
    seriesIds
      .filter((id) => !id.startsWith('.'))
      .map(async (seriesId) => {
        try {
          const filePath = getSeriesFilePath(storagePath, seriesId)
          return await readJson<Series>(filePath)
        } catch {
          return undefined
        }
      })
  )

  return seriesEntries
    .filter((entry): entry is Series => Boolean(entry))
    .sort((left, right) => left.name.localeCompare(right.name))
}

export async function getSeries(storagePath: string, seriesId: string): Promise<Series> {
  return readJson<Series>(getSeriesFilePath(storagePath, seriesId))
}

export async function createSeries(storagePath: string, input: SeriesInput): Promise<Series> {
  const seriesId = nanoid(12)
  const now = new Date().toISOString()
  const nextSeries: Series = {
    id: seriesId,
    name: input.name,
    description: input.description ?? '',
    createdAt: now,
    updatedAt: now,
    bookOrder: [],
    bibleCategories: DEFAULT_SERIES_BIBLE_CATEGORIES.map((category) => ({ ...category }))
  }

  const seriesDir = getSeriesDir(storagePath, seriesId)
  await ensureDir(seriesDir)
  await ensureDir(`${seriesDir}/bible`)
  await ensureDir(`${seriesDir}/books`)
  await writeJsonAtomic(getSeriesFilePath(storagePath, seriesId), nextSeries)
  return nextSeries
}

export async function writeSeriesUnlocked(storagePath: string, series: Series): Promise<Series> {
  const filePath = getSeriesFilePath(storagePath, series.id)
  const updated = {
    ...series,
    updatedAt: new Date().toISOString()
  }
  await writeJsonAtomic(filePath, updated)
  return updated
}

export async function updateSeries(storagePath: string, series: Series): Promise<Series> {
  const filePath = getSeriesFilePath(storagePath, series.id)
  return withFileLock(filePath, async () => {
    // Always preserve authoritative on-disk bookOrder; propagate unexpected read errors instead of clobbering.
    let latestOnDisk: Series | undefined
    try {
      latestOnDisk = await getSeries(storagePath, series.id)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') {
        throw error
      }
      latestOnDisk = undefined
    }
    return writeSeriesUnlocked(storagePath, {
      ...latestOnDisk,
      ...series,
      bookOrder: latestOnDisk ? latestOnDisk.bookOrder : series.bookOrder
    })
  })
}
