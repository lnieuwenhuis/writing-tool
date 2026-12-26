import { randomUUID } from 'node:crypto'
import { promises as fs, readFileSync, readlinkSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { WorkspaceHealthIssue } from '@shared/types'

const CURRENT_HOSTNAME = hostname()
const CURRENT_BOOT_ID = readLinuxBootIdSync()
const CURRENT_PID_NS = readLinuxPidNamespaceSync()
const CURRENT_PROC_START_TIME = readProcessStartTimeSync(process.pid)
const activeLocks = new Map<string, Promise<void>>()
const recordedHealthIssues = new Map<string, WorkspaceHealthIssue>()
const quarantinedFileFingerprints = new Map<string, string>()

const LOCK_ACQUIRE_TIMEOUT_MS = 10_000
const CORRUPT_LOCK_FALLBACK_AGE_MS = 5 * 60_000
const UNSUPPORTED_DIR_SYNC_CODES = new Set([
  'EINVAL',
  'EBADF',
  'EPERM',
  'EISDIR',
  'ENOTSUP',
  'EOPNOTSUPP',
  'EROFS',
  'ENOSYS'
])

function readLinuxBootIdSync(): string | undefined {
  if (process.platform !== 'linux') {
    return undefined
  }
  try {
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf-8').trim() || undefined
  } catch {
    return undefined
  }
}

function readLinuxPidNamespaceSync(): string | undefined {
  if (process.platform !== 'linux') {
    return undefined
  }
  try {
    return readlinkSync('/proc/self/ns/pid') || undefined
  } catch {
    return undefined
  }
}

function readProcessStartTimeSync(pid: number): string | undefined {
  if (process.platform !== 'linux' || !Number.isInteger(pid) || pid <= 0) {
    return undefined
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf-8')
    const closeParen = stat.lastIndexOf(')')
    if (closeParen === -1) {
      return undefined
    }
    const fieldsAfterComm = stat.slice(closeParen + 2).trim().split(/\s+/)
    // Field 22 in /proc/<pid>/stat (starttime) is index 19 after comm (field 2).
    return fieldsAfterComm[19] || undefined
  } catch {
    return undefined
  }
}

interface LockFileRecord {
  pid?: number
  hostname?: string
  bootId?: string
  pidNamespace?: string
  procStartTime?: string
  token?: string
  createdAt?: number
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    return code === 'EPERM'
  }
}

function isLockOwnerAlive(record: LockFileRecord): boolean {
  if (typeof record.pid !== 'number' || !Number.isInteger(record.pid) || record.pid <= 0) {
    return false
  }

  // If the lock came from another host or a different Linux PID namespace (e.g. another container
  // sharing a synced folder), our local process table cannot prove whether that remote PID is alive.
  if (record.hostname && record.hostname !== CURRENT_HOSTNAME) {
    return true
  }
  if (record.pidNamespace && CURRENT_PID_NS && record.pidNamespace !== CURRENT_PID_NS) {
    return true
  }

  // Same host rebooted since lock creation: the previous kernel instance is definitely gone.
  if (
    record.hostname === CURRENT_HOSTNAME &&
    record.bootId &&
    CURRENT_BOOT_ID &&
    record.bootId !== CURRENT_BOOT_ID
  ) {
    return false
  }

  if (!isProcessAlive(record.pid)) {
    return false
  }

  // Within the verified same Linux PID namespace, a mismatched kernel starttime proves PID reuse.
  if (record.procStartTime) {
    const currentStartTime = readProcessStartTimeSync(record.pid)
    if (currentStartTime && currentStartTime !== record.procStartTime) {
      return false
    }
  }
  return true
}

const RECOVERY_TOMBSTONE_TTL_MS = 30_000

async function tryBreakStaleLock(lockPath: string): Promise<boolean> {
  let deadToken: string | undefined
  try {
    const raw = await fs.readFile(lockPath, 'utf-8')
    const parsed = JSON.parse(raw) as LockFileRecord
    const ownerDead = typeof parsed.pid === 'number' && !isLockOwnerAlive(parsed)
    if (!ownerDead || !parsed.token) {
      return false
    }
    deadToken = parsed.token
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT') {
      return true
    }
    // Only consider an unreadable/truncated lockfile stale if it is genuinely old.
    try {
      const stat = await fs.stat(lockPath)
      if (Date.now() - stat.mtimeMs <= CORRUPT_LOCK_FALLBACK_AGE_MS) {
        return false
      }
      deadToken = `corrupt-${Math.floor(stat.mtimeMs)}-${stat.size}`
    } catch {
      return true
    }
  }

  // Strictly sequential O_EXCL recovery handoff chain:
  // Tombstones are NEVER unlinked during recovery, so two processes reading the same dead
  // recovery file can never unlink each other's newly acquired recovery lock. If a recoverer
  // itself dies, the next live recoverer claims the unique next link keyed on the dead
  // recoverer's UUID token. Old tombstones are garbage-collected by future lock holders.
  const safeDeadToken = deadToken.replace(/[^a-zA-Z0-9._-]/g, '_')
  const myRecToken = `${process.pid}-${randomUUID()}`
  let chainPath = `${lockPath}.recover.${safeDeadToken}`
  const visitedChainPaths = new Set<string>()
  let acquiredRecovery = false

  for (let hop = 0; ; hop += 1) {
    if (visitedChainPaths.has(chainPath)) {
      return false
    }
    visitedChainPaths.add(chainPath)
    try {
      const recoverHandle = await fs.open(chainPath, 'wx', 0o600)
      try {
        await recoverHandle.writeFile(
          JSON.stringify({
            pid: process.pid,
            hostname: CURRENT_HOSTNAME,
            bootId: CURRENT_BOOT_ID,
            pidNamespace: CURRENT_PID_NS,
            procStartTime: CURRENT_PROC_START_TIME,
            token: myRecToken,
            targetToken: deadToken,
            createdAt: Date.now()
          }),
          'utf-8'
        )
      } finally {
        await recoverHandle.close().catch(() => undefined)
      }
      acquiredRecovery = true
      break
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'EEXIST') {
        return false
      }

      // Inspect the holder of this recovery link without unlinking it.
      try {
        const rawRec = await fs.readFile(chainPath, 'utf-8')
        const parsedRec = JSON.parse(rawRec) as LockFileRecord
        if (typeof parsedRec.pid === 'number' && isLockOwnerAlive(parsedRec)) {
          return false
        }
        if (parsedRec.token) {
          const safePrevRec = parsedRec.token.replace(/[^a-zA-Z0-9._-]/g, '_')
          chainPath = `${lockPath}.recover.${safeDeadToken}.${safePrevRec}`
          continue
        }
      } catch {
        // Fall through to age-based hop advance if the recovery file was left empty/corrupt by a mid-write crash.
      }

      try {
        const stat = await fs.stat(chainPath)
        if (Date.now() - stat.mtimeMs > CORRUPT_LOCK_FALLBACK_AGE_MS) {
          chainPath = `${lockPath}.recover.${safeDeadToken}.hop${hop + 1}`
          continue
        }
      } catch {
        // Ignore stat error and retry.
      }
      return false
    }
  }

  if (!acquiredRecovery) {
    return false
  }

  try {
    // Re-read lockPath as the unique authorized recoverer for deadToken and unlink ONLY if deadToken is still present.
    const raw = await fs.readFile(lockPath, 'utf-8')
    const parsed = JSON.parse(raw) as LockFileRecord
    if (parsed.token !== deadToken) {
      return false
    }
    if (typeof parsed.pid === 'number' && isLockOwnerAlive(parsed)) {
      return false
    }
    await fs.unlink(lockPath).catch(() => undefined)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT') {
      return true
    }
    // Corrupt lockfile recovery path: verify the file's mtime/size fingerprint still matches before unlinking.
    if (deadToken.startsWith('corrupt-')) {
      try {
        const stat = await fs.stat(lockPath)
        if (`corrupt-${Math.floor(stat.mtimeMs)}-${stat.size}` === deadToken) {
          await fs.unlink(lockPath).catch(() => undefined)
          return true
        }
      } catch {
        return true
      }
    }
    return false
  }
}

async function cleanupExpiredRecoveryTombstones(lockPath: string): Promise<void> {
  try {
    const dir = dirname(lockPath)
    const prefix = `${lockPath.slice(dir.length + 1)}.recover.`
    const entries = await fs.readdir(dir)
    const now = Date.now()
    for (const entry of entries) {
      if (!entry.startsWith(prefix)) {
        continue
      }
      const fullPath = join(dir, entry)
      const stat = await fs.stat(fullPath).catch(() => undefined)
      if (stat && now - stat.mtimeMs > RECOVERY_TOMBSTONE_TTL_MS) {
        await fs.unlink(fullPath).catch(() => undefined)
      }
    }
  } catch {
    // Best-effort tombstone cleanup.
  }
}

async function releaseOwnedLock(lockPath: string, expectedToken: string): Promise<void> {
  try {
    const raw = await fs.readFile(lockPath, 'utf-8')
    const parsed = JSON.parse(raw) as { token?: string }
    if (parsed.token !== expectedToken) {
      return
    }
    await cleanupExpiredRecoveryTombstones(lockPath)
    await fs.unlink(lockPath).catch(() => undefined)
  } catch {
    // Lock already gone or unreadable; do not blindly unlink another writer's lock.
  }
}

async function acquireCrossProcessLock(normalizedKey: string): Promise<() => Promise<void>> {
  const lockPath = `${normalizedKey}.wtlock`
  const lockDir = dirname(lockPath)
  await ensureDir(lockDir)

  const deadline = Date.now() + LOCK_ACQUIRE_TIMEOUT_MS
  const token = `${process.pid}-${randomUUID()}`
  let attempt = 0

  while (true) {
    try {
      const handle = await fs.open(lockPath, 'wx', 0o600)
      try {
        await handle.writeFile(
          JSON.stringify({
            pid: process.pid,
            hostname: CURRENT_HOSTNAME,
            bootId: CURRENT_BOOT_ID,
            pidNamespace: CURRENT_PID_NS,
            procStartTime: CURRENT_PROC_START_TIME,
            token,
            createdAt: Date.now()
          }),
          'utf-8'
        )
      } finally {
        await handle.close().catch(() => undefined)
      }

      return async () => {
        await releaseOwnedLock(lockPath, token)
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code !== 'EEXIST') {
        throw error
      }

      if (Date.now() >= deadline) {
        const broke = await tryBreakStaleLock(lockPath)
        if (broke) {
          continue
        }
        throw new Error(`Timed out waiting for lock on ${normalizedKey}`)
      }

      if (attempt > 0 && attempt % 5 === 0) {
        await tryBreakStaleLock(lockPath)
      }

      attempt += 1
      const backoffMs = Math.min(100, 10 + attempt * 10)
      await new Promise((resolveDelay) => setTimeout(resolveDelay, backoffMs))
    }
  }
}

export function withFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const normalizedKey = resolve(key)
  const previous = activeLocks.get(normalizedKey) ?? Promise.resolve()
  const next = previous.then(async () => {
    const releaseCrossProcess = await acquireCrossProcessLock(normalizedKey)
    try {
      return await fn()
    } finally {
      await releaseCrossProcess()
    }
  })
  // Attach a rejection sink so internal queue bookkeeping never emits an unhandledRejection.
  const tracked = next
    .then(
      () => undefined,
      () => undefined
    )
    .finally(() => {
      if (activeLocks.get(normalizedKey) === tracked) {
        activeLocks.delete(normalizedKey)
      }
    })
  activeLocks.set(normalizedKey, tracked)
  return next
}

export function getRecordedHealthIssues(): WorkspaceHealthIssue[] {
  return Array.from(recordedHealthIssues.values())
}

export function clearRecordedHealthIssues(): void {
  recordedHealthIssues.clear()
}

export function recordHealthIssue(issue: WorkspaceHealthIssue): void {
  const key = `${issue.kind}:${issue.path ?? issue.message}`
  recordedHealthIssues.set(key, issue)
}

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

export async function directoryExists(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath)
    return stat.isDirectory()
  } catch {
    return false
  }
}

export async function quarantineCorruptFile(
  filePath: string,
  cause: unknown
): Promise<string | undefined> {
  const resolvedPath = resolve(filePath)
  let fingerprint: string | undefined
  try {
    const stat = await fs.stat(resolvedPath)
    fingerprint = `${stat.mtimeMs}:${stat.size}`
    if (quarantinedFileFingerprints.get(resolvedPath) === fingerprint) {
      return undefined
    }
  } catch {
    // Proceed even if stat fails.
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = `${filePath}.corrupt.${timestamp}.bak`
  try {
    // Move the corrupt file out of the .json path so repeated scans never re-quarantine it.
    await fs.rename(filePath, backupPath)
    if (fingerprint) {
      quarantinedFileFingerprints.set(resolvedPath, fingerprint)
    }
    recordHealthIssue({
      kind: 'corrupt-file',
      path: filePath,
      backupPath,
      message: `Corrupt JSON detected in ${filePath}. It was moved to ${backupPath}. (${
        cause instanceof Error ? cause.message : String(cause)
      })`
    })
    return backupPath
  } catch {
    try {
      await fs.copyFile(filePath, backupPath)
      if (fingerprint) {
        quarantinedFileFingerprints.set(resolvedPath, fingerprint)
      }
      recordHealthIssue({
        kind: 'corrupt-file',
        path: filePath,
        backupPath,
        message: `Corrupt JSON detected in ${filePath}. A backup was preserved at ${backupPath}. (${
          cause instanceof Error ? cause.message : String(cause)
        })`
      })
      return backupPath
    } catch {
      recordHealthIssue({
        kind: 'corrupt-file',
        path: filePath,
        message: `Corrupt JSON detected in ${filePath}: ${
          cause instanceof Error ? cause.message : String(cause)
        }`
      })
      return undefined
    }
  }
}

export async function readExternalJson<T>(filePath: string): Promise<T> {
  const content = await fs.readFile(filePath, 'utf-8')
  return JSON.parse(content) as T
}

export async function readJson<T>(filePath: string, fallback?: T): Promise<T> {
  try {
    const content = await fs.readFile(filePath, 'utf-8')
    try {
      return JSON.parse(content) as T
    } catch (parseError) {
      await quarantineCorruptFile(filePath, parseError)
      if (fallback !== undefined) {
        return fallback
      }
      throw parseError
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' && fallback !== undefined) {
      return fallback
    }

    throw error
  }
}

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const parentDir = dirname(filePath)
  await ensureDir(parentDir)

  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  const payload = `${JSON.stringify(value, null, 2)}\n`

  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(tempPath, 'wx', 0o600)
    await handle.writeFile(payload, 'utf-8')
    await handle.sync()
    await handle.close()
    handle = undefined

    await renameWithRetry(tempPath, filePath)
    await syncDirectoryBestEffort(parentDir)
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined)
    }
    await fs.unlink(tempPath).catch(() => undefined)
    throw error
  }
}

async function renameWithRetry(fromPath: string, toPath: string): Promise<void> {
  try {
    await fs.rename(fromPath, toPath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
      await fs.rename(fromPath, toPath)
      return
    }
    throw error
  }
}

async function syncDirectoryBestEffort(dirPath: string): Promise<void> {
  let dirHandle: fs.FileHandle | undefined
  try {
    dirHandle = await fs.open(dirPath, 'r')
    await dirHandle.sync()
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code && UNSUPPORTED_DIR_SYNC_CODES.has(code)) {
      return
    }
    // Propagate genuine storage durability failures (e.g. EIO, ENOSPC, EDQUOT).
    throw error
  } finally {
    if (dirHandle) {
      await dirHandle.close().catch(() => undefined)
    }
  }
}

export async function removeFile(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT') {
      return
    }
    throw error
  }
}

export async function listDirectoryEntries(dirPath: string): Promise<string[]> {
  if (!(await fileExists(dirPath))) {
    return []
  }

  return fs.readdir(dirPath)
}

export async function listJsonFiles(dirPath: string): Promise<string[]> {
  const entries = await listDirectoryEntries(dirPath)
  return entries
    .filter((entry) => entry.endsWith('.json') && !entry.endsWith('.tmp'))
    .map((entry) => join(dirPath, entry))
}

export async function listSubdirectories(dirPath: string): Promise<string[]> {
  if (!(await fileExists(dirPath))) {
    return []
  }

  const entries = await fs.readdir(dirPath, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
}
