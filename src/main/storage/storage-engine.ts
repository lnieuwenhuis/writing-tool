import { promises as fs } from 'fs'
import { dirname, join } from 'path'

export async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true })
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

export async function readJson<T>(filePath: string, fallback?: T): Promise<T> {
  try {
    const content = await fs.readFile(filePath, 'utf-8')
    return JSON.parse(content) as T
  } catch (error) {
    if (fallback !== undefined) {
      return fallback
    }

    throw error
  }
}

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const tempPath = `${filePath}.${Date.now()}.tmp`
  await ensureDir(dirname(filePath))
  await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf-8')
  await fs.rename(tempPath, filePath)
}

export async function removeFile(filePath: string): Promise<void> {
  if (!(await fileExists(filePath))) {
    return
  }

  await fs.unlink(filePath)
}

export async function listDirectoryEntries(dirPath: string): Promise<string[]> {
  if (!(await fileExists(dirPath))) {
    return []
  }

  return fs.readdir(dirPath)
}

export async function listJsonFiles(dirPath: string): Promise<string[]> {
  const entries = await listDirectoryEntries(dirPath)
  return entries.filter((entry) => entry.endsWith('.json')).map((entry) => join(dirPath, entry))
}

export async function listSubdirectories(dirPath: string): Promise<string[]> {
  if (!(await fileExists(dirPath))) {
    return []
  }

  const entries = await fs.readdir(dirPath, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
}
