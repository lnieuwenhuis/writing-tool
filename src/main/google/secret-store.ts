import { promises as fs } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { AppSettings, GoogleAuthState } from '@shared/types'
import { ensureDir, fileExists, withFileLock, writeJsonAtomic } from '../storage/storage-engine'

export interface StoredGoogleSecrets {
  clientSecret?: string
  accessToken?: string
  refreshToken?: string
  expiryDate?: number
}

interface SecretStoreEntry {
  encrypted: boolean
  payload: string
}

interface SecretStoreFile {
  version: 1
  entries: Record<string, SecretStoreEntry>
}

interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

let customSecretsFilePathForTests: string | undefined

export function setSecretStorePathForTests(filePath: string | undefined): void {
  customSecretsFilePathForTests = filePath
}

export function isSecretStoreAvailable(): boolean {
  return Boolean(customSecretsFilePathForTests || process.versions.electron)
}

function getSafeStorage(): SafeStorageLike | undefined {
  if (!process.versions.electron) {
    return undefined
  }
  try {
    // Dynamic require keeps this module testable outside the Electron runtime (e.g. Vitest).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { safeStorage?: SafeStorageLike }
    return electron.safeStorage
  } catch {
    return undefined
  }
}

export function getGoogleSecretStorePath(): string {
  if (customSecretsFilePathForTests) {
    return customSecretsFilePathForTests
  }

  if (process.versions.electron) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as { app?: { getPath(name: string): string } }
      if (electron.app) {
        return join(electron.app.getPath('userData'), 'google-secrets.json')
      }
    } catch {
      // Fallback handled below when running outside Electron without a test override.
    }
  }

  throw new Error('Google secret store path is unavailable outside Electron without a configured path')
}

function workspaceKey(storagePath: string): string {
  return resolve(storagePath)
}

async function readSecretStoreFile(storePath: string): Promise<SecretStoreFile> {
  if (!(await fileExists(storePath))) {
    return { version: 1, entries: {} }
  }

  try {
    const raw = await fs.readFile(storePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<SecretStoreFile>
    if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
      return { version: 1, entries: { ...parsed.entries } }
    }
  } catch {
    // Treat unreadable local secret file as empty rather than crashing workspace load.
  }

  return { version: 1, entries: {} }
}

async function writeSecretStoreFile(storePath: string, data: SecretStoreFile): Promise<void> {
  await ensureDir(dirname(storePath))
  await writeJsonAtomic(storePath, data)
  try {
    await fs.chmod(storePath, 0o600)
  } catch {
    // Best effort on platforms that ignore POSIX file modes (Windows).
  }
}

function encodeSecrets(secrets: StoredGoogleSecrets): SecretStoreEntry {
  const serialized = JSON.stringify(secrets)
  const safeStorage = getSafeStorage()
  if (safeStorage?.isEncryptionAvailable()) {
    return {
      encrypted: true,
      payload: safeStorage.encryptString(serialized).toString('base64')
    }
  }

  return {
    encrypted: false,
    payload: Buffer.from(serialized, 'utf-8').toString('base64')
  }
}

function decodeSecrets(entry: SecretStoreEntry | undefined): StoredGoogleSecrets {
  if (!entry || typeof entry.payload !== 'string') {
    return {}
  }

  try {
    let serialized: string
    if (entry.encrypted) {
      const safeStorage = getSafeStorage()
      if (!safeStorage?.isEncryptionAvailable()) {
        return {}
      }
      serialized = safeStorage.decryptString(Buffer.from(entry.payload, 'base64'))
    } else {
      serialized = Buffer.from(entry.payload, 'base64').toString('utf-8')
    }

    const parsed = JSON.parse(serialized) as StoredGoogleSecrets
    return {
      clientSecret: typeof parsed.clientSecret === 'string' ? parsed.clientSecret : undefined,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      expiryDate: typeof parsed.expiryDate === 'number' ? parsed.expiryDate : undefined
    }
  } catch {
    return {}
  }
}

export async function readGoogleSecrets(storagePath: string): Promise<StoredGoogleSecrets> {
  const storePath = getGoogleSecretStorePath()
  const store = await readSecretStoreFile(storePath)
  return decodeSecrets(store.entries[workspaceKey(storagePath)])
}

export async function saveGoogleSecrets(
  storagePath: string,
  patch: StoredGoogleSecrets,
  options: { replace?: boolean } = {}
): Promise<StoredGoogleSecrets> {
  const storePath = getGoogleSecretStorePath()
  const key = workspaceKey(storagePath)

  return withFileLock(storePath, async () => {
    const store = await readSecretStoreFile(storePath)
    const existing = options.replace ? {} : decodeSecrets(store.entries[key])
    const merged: StoredGoogleSecrets = {
      clientSecret: patch.clientSecret !== undefined ? patch.clientSecret : existing.clientSecret,
      accessToken: patch.accessToken !== undefined ? patch.accessToken : existing.accessToken,
      refreshToken: patch.refreshToken !== undefined ? patch.refreshToken : existing.refreshToken,
      expiryDate: patch.expiryDate !== undefined ? patch.expiryDate : existing.expiryDate
    }

    const hasAnySecret = Boolean(
      merged.clientSecret || merged.accessToken || merged.refreshToken || merged.expiryDate
    )
    if (hasAnySecret) {
      store.entries[key] = encodeSecrets(merged)
    } else {
      delete store.entries[key]
    }

    await writeSecretStoreFile(storePath, store)
    return merged
  })
}

export async function clearGoogleTokens(storagePath: string): Promise<void> {
  const storePath = getGoogleSecretStorePath()
  const key = workspaceKey(storagePath)

  await withFileLock(storePath, async () => {
    const store = await readSecretStoreFile(storePath)
    const existing = decodeSecrets(store.entries[key])
    const next: StoredGoogleSecrets = {
      clientSecret: existing.clientSecret
    }

    if (next.clientSecret) {
      store.entries[key] = encodeSecrets(next)
    } else {
      delete store.entries[key]
    }

    await writeSecretStoreFile(storePath, store)
  })
}

export function stripGoogleSecrets(googleAuth: GoogleAuthState | undefined): GoogleAuthState {
  return {
    connected: googleAuth?.connected ?? false,
    email: googleAuth?.email,
    clientId: googleAuth?.clientId,
    hasClientSecret: googleAuth?.hasClientSecret || Boolean(googleAuth?.clientSecret),
    expiryDate: googleAuth?.expiryDate,
    grantedScopes: googleAuth?.grantedScopes
  }
}

export function stripGoogleSecretsFromSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    googleAuth: stripGoogleSecrets(settings.googleAuth)
  }
}

export function hasLegacyPlaintextSecrets(googleAuth: GoogleAuthState | undefined): boolean {
  return Boolean(googleAuth?.clientSecret || googleAuth?.accessToken || googleAuth?.refreshToken)
}

export async function hydrateGoogleAuth(
  storagePath: string,
  googleAuth: GoogleAuthState | undefined
): Promise<GoogleAuthState & StoredGoogleSecrets> {
  const secrets = await readGoogleSecrets(storagePath)
  return {
    ...stripGoogleSecrets(googleAuth),
    clientSecret: secrets.clientSecret ?? googleAuth?.clientSecret,
    accessToken: secrets.accessToken ?? googleAuth?.accessToken,
    refreshToken: secrets.refreshToken ?? googleAuth?.refreshToken,
    expiryDate: secrets.expiryDate ?? googleAuth?.expiryDate,
    hasClientSecret: Boolean(secrets.clientSecret ?? googleAuth?.clientSecret ?? googleAuth?.hasClientSecret)
  }
}
