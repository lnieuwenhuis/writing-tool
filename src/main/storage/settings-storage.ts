import { app } from 'electron'
import { basename, join } from 'node:path'
import { BASE_APP_SETTINGS } from '@shared/types'
import type {
  AppSettings,
  BootstrapPayload,
  DriveDetectionResult,
  LocalBootstrapState,
  SetupStorageInput
} from '@shared/types'
import {
  hasLegacyPlaintextSecrets,
  isSecretStoreAvailable,
  readGoogleSecrets,
  saveGoogleSecrets,
  stripGoogleSecrets
} from '../google/secret-store'
import { detectGoogleDrive, getDetectedStoragePath } from './drive-detector'
import {
  clearRecordedHealthIssues,
  directoryExists,
  ensureDir,
  fileExists,
  readJson,
  withFileLock,
  writeJsonAtomic
} from './storage-engine'
import { getSeriesRoot, getSessionsDir, getSettingsPath } from './path-utils'

const BOOTSTRAP_FILE_NAME = 'bootstrap.json'

export function getBootstrapFilePath(): string {
  return join(app.getPath('userData'), BOOTSTRAP_FILE_NAME)
}

export async function readBootstrapState(): Promise<LocalBootstrapState> {
  const bootstrapPath = getBootstrapFilePath()
  return readJson<LocalBootstrapState>(bootstrapPath, {})
}

export async function writeBootstrapState(state: LocalBootstrapState): Promise<void> {
  const bootstrapPath = getBootstrapFilePath()
  await withFileLock(bootstrapPath, async () => {
    await ensureDir(app.getPath('userData'))
    await writeJsonAtomic(bootstrapPath, state)
  })
}

export async function updateBootstrapState(
  updater: (current: LocalBootstrapState) => LocalBootstrapState
): Promise<LocalBootstrapState> {
  const bootstrapPath = getBootstrapFilePath()
  return withFileLock(bootstrapPath, async () => {
    const current = await readJson<LocalBootstrapState>(bootstrapPath, {})
    const next = updater(current)
    await ensureDir(app.getPath('userData'))
    await writeJsonAtomic(bootstrapPath, next)
    return next
  })
}

export async function resolveStoragePath(
  bootstrapState?: LocalBootstrapState,
  driveDetection?: DriveDetectionResult
): Promise<string | undefined> {
  const bootstrap = bootstrapState ?? (await readBootstrapState())
  const detection = driveDetection ?? (await detectGoogleDrive())

  if (bootstrap.storagePathOverride) {
    return normalizeExistingStoragePath(bootstrap.storagePathOverride)
  }

  const detectedPath = getDetectedStoragePath(detection)
  return detectedPath ? normalizeExistingStoragePath(detectedPath) : undefined
}

export async function loadSettings(storagePath: string): Promise<AppSettings | undefined> {
  const settingsPath = getSettingsPath(storagePath)
  if (!(await fileExists(settingsPath))) {
    return undefined
  }

  try {
    const rawSettings = await readJson<AppSettings>(settingsPath)
    let hasClientSecret = false
    let hasLocalTokens = false
    let migrationFailed = false

    if (hasLegacyPlaintextSecrets(rawSettings.googleAuth)) {
      if (isSecretStoreAvailable()) {
        // Propagate or preserve legacy credentials on migration failure so we never destroy the only saved copy.
        try {
          const existingLocal = await readGoogleSecrets(storagePath)
          const existingHasLocalTokens = Boolean(
            existingLocal.accessToken || existingLocal.refreshToken
          )
          const effectiveSecrets = existingHasLocalTokens
            ? existingLocal
            : await saveGoogleSecrets(storagePath, {
                clientSecret: rawSettings.googleAuth?.clientSecret,
                accessToken: rawSettings.googleAuth?.accessToken,
                refreshToken: rawSettings.googleAuth?.refreshToken,
                expiryDate: rawSettings.googleAuth?.expiryDate
              })
          hasClientSecret = Boolean(effectiveSecrets.clientSecret)
          hasLocalTokens = Boolean(effectiveSecrets.accessToken || effectiveSecrets.refreshToken)
          const sanitized = normalizeSettings(storagePath, {
            ...rawSettings,
            googleAuth: {
              ...stripGoogleSecrets(rawSettings.googleAuth),
              connected: hasLocalTokens,
              hasClientSecret
            }
          })
          await withFileLock(settingsPath, async () => {
            await writeJsonAtomic(settingsPath, sanitized)
          })
          return sanitized
        } catch (migrationError) {
          migrationFailed = true
          console.error(
            'Failed to migrate legacy Google credentials to local secret store; preserving settings.json on disk.',
            migrationError
          )
        }
      }
    } else if (isSecretStoreAvailable()) {
      const storedSecrets = await readGoogleSecrets(storagePath)
      hasClientSecret = Boolean(storedSecrets.clientSecret)
      hasLocalTokens = Boolean(storedSecrets.accessToken || storedSecrets.refreshToken)
    }

    const derivedConnected = migrationFailed
      ? false
      : isSecretStoreAvailable()
        ? hasLocalTokens
        : Boolean(rawSettings.googleAuth?.connected)

    return normalizeSettings(storagePath, {
      ...rawSettings,
      googleAuth: {
        ...stripGoogleSecrets(rawSettings.googleAuth),
        connected: derivedConnected,
        hasClientSecret
      }
    })
  } catch (error) {
    // Only replace settings with defaults on genuine JSON corruption (already quarantined by readJson).
    // Rethrow transient I/O/lock errors so valid settings are never overwritten.
    if (error instanceof SyntaxError) {
      const recovered = createDefaultSettings(storagePath)
      await saveSettings(recovered)
      return recovered
    }
    throw error
  }
}

export function createDefaultSettings(storagePath: string): AppSettings {
  return {
    storagePath,
    ...BASE_APP_SETTINGS,
    hasCompletedSetup: true
  }
}

export async function saveSettings(
  settings: AppSettings,
  options: { skipLegacyMigration?: boolean } = {}
): Promise<AppSettings> {
  const settingsPath = getSettingsPath(settings.storagePath)
  let hasClientSecret = false
  let hasLocalTokens = false

  if (hasLegacyPlaintextSecrets(settings.googleAuth)) {
    // Fail closed if persisting supplied credentials into the local secret store fails.
    const stored = await saveGoogleSecrets(settings.storagePath, {
      clientSecret: settings.googleAuth?.clientSecret,
      accessToken: settings.googleAuth?.accessToken,
      refreshToken: settings.googleAuth?.refreshToken,
      expiryDate: settings.googleAuth?.expiryDate
    })
    hasClientSecret = Boolean(stored.clientSecret)
    hasLocalTokens = Boolean(stored.accessToken || stored.refreshToken)
  } else if (isSecretStoreAvailable()) {
    const stored = await readGoogleSecrets(settings.storagePath)
    hasClientSecret = Boolean(stored.clientSecret)
    hasLocalTokens = Boolean(stored.accessToken || stored.refreshToken)
  }

  return withFileLock(settingsPath, async () => {
    // Never overwrite an unmigrated legacy settings.json on disk unless either migrated safely
    // or explicitly replaced by a fresh connect/disconnect action.
    if (!options.skipLegacyMigration) {
      let existingRaw: AppSettings | undefined
      try {
        existingRaw = await readJson<AppSettings>(settingsPath)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code !== 'ENOENT' && !(error instanceof SyntaxError)) {
          throw error
        }
      }

      if (existingRaw && hasLegacyPlaintextSecrets(existingRaw.googleAuth)) {
        if (!isSecretStoreAvailable()) {
          throw new Error(
            'Cannot overwrite settings.json with unmigrated Google credentials while local secret store is unavailable'
          )
        }
        // Only migrate legacy credentials if this device has no fresher local tokens already saved.
        if (!hasLocalTokens) {
          const migrated = await saveGoogleSecrets(settings.storagePath, {
            clientSecret: existingRaw.googleAuth?.clientSecret,
            accessToken: existingRaw.googleAuth?.accessToken,
            refreshToken: existingRaw.googleAuth?.refreshToken,
            expiryDate: existingRaw.googleAuth?.expiryDate
          })
          hasClientSecret = Boolean(migrated.clientSecret)
          hasLocalTokens = Boolean(migrated.accessToken || migrated.refreshToken)
        }
      }
    }

    // Derive connection status strictly from device-local tokens when the local secret store is active
    // so saving settings on an unconnected second device never disables sync on the original device.
    const derivedConnected = isSecretStoreAvailable()
      ? hasLocalTokens
      : Boolean(settings.googleAuth?.connected)

    const normalized = normalizeSettings(settings.storagePath, {
      ...settings,
      googleAuth: {
        ...stripGoogleSecrets(settings.googleAuth),
        connected: derivedConnected,
        hasClientSecret
      }
    })
    await writeJsonAtomic(settingsPath, normalized)
    return normalized
  })
}

export async function initializeStorage(input: SetupStorageInput): Promise<AppSettings> {
  const normalizedStoragePath = await normalizeNewStoragePath(input.storagePath)
  await ensureDir(normalizedStoragePath)
  await ensureDir(getSeriesRoot(normalizedStoragePath))
  await ensureDir(getSessionsDir(normalizedStoragePath))

  const existingSettings = await loadSettings(normalizedStoragePath)
  const nextSettings: AppSettings = {
    ...(existingSettings ?? createDefaultSettings(normalizedStoragePath)),
    storagePath: normalizedStoragePath,
    hasCompletedSetup: true
  }

  await saveSettings(nextSettings)

  await updateBootstrapState((bootstrap) => ({
    ...bootstrap,
    storagePathOverride: normalizedStoragePath,
    manualStoragePath: input.manualStoragePath ?? false,
    hasCompletedSetup: true
  }))

  return nextSettings
}

export async function relocateWorkspace(input: SetupStorageInput): Promise<AppSettings> {
  const resolved = await normalizeExistingStoragePath(input.storagePath)
  if (!(await directoryExists(resolved))) {
    throw new Error(`Selected folder does not exist: ${resolved}`)
  }

  if (!(await looksLikeWorkspaceRoot(resolved))) {
    throw new Error(
      `No WritingTool workspace was found in "${resolved}". Pick the moved WritingTool folder (or its parent), or run Full Setup to create a new workspace.`
    )
  }

  clearRecordedHealthIssues()
  return initializeStorage({
    storagePath: resolved,
    manualStoragePath: input.manualStoragePath ?? true
  })
}

export async function loadBootstrapContext(): Promise<BootstrapPayload> {
  const bootstrap = await readBootstrapState()
  const driveDetection = await detectGoogleDrive()
  const storagePath = await resolveStoragePath(bootstrap, driveDetection)

  if (
    storagePath &&
    bootstrap.storagePathOverride &&
    storagePath !== bootstrap.storagePathOverride
  ) {
    const legacySettings = await loadSettings(bootstrap.storagePathOverride)
    const normalizedSettings = await loadSettings(storagePath)

    if (legacySettings && (!normalizedSettings || !normalizedSettings.hasCompletedSetup)) {
      await saveSettings({
        ...(normalizedSettings ?? createDefaultSettings(storagePath)),
        ...legacySettings,
        storagePath,
        hasCompletedSetup: true
      })
    }

    await updateBootstrapState((current) => ({
      ...current,
      storagePathOverride: storagePath
    }))
  }

  const folderPresent = storagePath ? await directoryExists(storagePath) : false
  const settings = storagePath && folderPresent ? await loadSettings(storagePath) : undefined

  // Only treat the workspace as missing when setup was previously completed (not explicitly reset via Run Full Setup).
  const expectedConfiguredWorkspace =
    bootstrap.hasCompletedSetup === true ||
    (bootstrap.hasCompletedSetup === undefined && Boolean(bootstrap.storagePathOverride))
  const workspaceMissing = Boolean(expectedConfiguredWorkspace && (!folderPresent || !settings))
  const setupCompleted = Boolean(
    bootstrap.hasCompletedSetup !== false &&
      (settings?.hasCompletedSetup || bootstrap.hasCompletedSetup)
  )

  return {
    bootstrap,
    driveDetection,
    settings,
    setupCompleted,
    workspaceMissing,
    missingStoragePath: workspaceMissing ? storagePath ?? bootstrap.storagePathOverride : undefined
  }
}

export async function markSetupIncomplete(): Promise<void> {
  const existingBootstrap = await readBootstrapState()
  const existingPath = existingBootstrap.storagePathOverride
  const existingPathPresent = existingPath ? await directoryExists(existingPath) : false

  const updatedBootstrap = await updateBootstrapState((bootstrap) => ({
    ...bootstrap,
    hasCompletedSetup: false,
    storagePathOverride: existingPathPresent ? bootstrap.storagePathOverride : undefined
  }))

  const storagePath = updatedBootstrap.storagePathOverride
  if (!storagePath || !(await directoryExists(storagePath))) {
    return
  }

  const settings = await loadSettings(storagePath)
  if (!settings) {
    return
  }

  await saveSettings({
    ...settings,
    hasCompletedSetup: false
  })
}

function normalizeSettings(resolvedStoragePath: string, settings: AppSettings): AppSettings {
  return {
    ...BASE_APP_SETTINGS,
    ...settings,
    // Always keep storagePath aligned with the actual directory it was loaded from (handles moved folders cleanly).
    storagePath: resolvedStoragePath,
    googleAuth: stripGoogleSecrets(settings.googleAuth)
  }
}

async function normalizeExistingStoragePath(storagePath: string): Promise<string> {
  if (basename(storagePath) === 'WritingTool') {
    return storagePath
  }

  const nestedPath = join(storagePath, 'WritingTool')
  if (await looksLikeWorkspaceRoot(nestedPath)) {
    return nestedPath
  }

  return storagePath
}

async function normalizeNewStoragePath(storagePath: string): Promise<string> {
  if (basename(storagePath) === 'WritingTool') {
    return storagePath
  }

  const nestedPath = join(storagePath, 'WritingTool')
  if (await looksLikeWorkspaceRoot(nestedPath)) {
    return nestedPath
  }

  if (await looksLikeWorkspaceRoot(storagePath)) {
    return storagePath
  }

  return nestedPath
}

async function looksLikeWorkspaceRoot(storagePath: string): Promise<boolean> {
  return (
    (await fileExists(getSettingsPath(storagePath))) ||
    (await fileExists(getSeriesRoot(storagePath))) ||
    (await fileExists(getSessionsDir(storagePath)))
  )
}
