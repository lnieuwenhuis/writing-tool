import { join } from 'node:path'
import { nanoid } from 'nanoid'
import type { SessionEntry, WordCountSession } from '@shared/types'
import {
  ensureDir,
  listJsonFiles,
  readJson,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import { getSessionsDir } from './path-utils'

export async function listRecentSessions(
  storagePath: string,
  limit = 7
): Promise<WordCountSession[]> {
  const sessionFiles = await listJsonFiles(getSessionsDir(storagePath))
  const sessions = await Promise.all(
    sessionFiles.map(async (sessionFile) => {
      try {
        return await readJson<WordCountSession>(sessionFile)
      } catch {
        return undefined
      }
    })
  )

  return sessions
    .filter((entry): entry is WordCountSession => Boolean(entry))
    .sort((left, right) => right.date.localeCompare(left.date))
    .slice(0, limit)
}

export async function recordWordsWritten(
  storagePath: string,
  entry: Omit<SessionEntry, 'id' | 'timestamp'> & { timestamp?: string }
): Promise<WordCountSession | undefined> {
  if (entry.wordsAdded <= 0) {
    return undefined
  }

  const date = formatLocalDate(new Date())
  const filePath = join(getSessionsDir(storagePath), `${date}.json`)

  return withFileLock(filePath, async () => {
    const existing = await readJson<WordCountSession>(filePath, {
      date,
      wordsWritten: 0,
      sessionsLog: []
    })
    const nextEntry: SessionEntry = {
      ...entry,
      id: nanoid(12),
      timestamp: entry.timestamp ?? new Date().toISOString()
    }
    const nextSession: WordCountSession = {
      ...existing,
      wordsWritten: existing.wordsWritten + entry.wordsAdded,
      sessionsLog: [...existing.sessionsLog, nextEntry]
    }

    await ensureDir(getSessionsDir(storagePath))
    await writeJsonAtomic(filePath, nextSession)
    return nextSession
  })
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}
