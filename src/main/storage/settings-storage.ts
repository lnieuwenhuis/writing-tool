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
    let hasClientSecret = Boolean(rawSettings.googleAuth?.hasClientSecret)

    if (hasLegacyPlaintextSecrets(rawSettings.googleAuth)) {
      try {
        const migrated = await saveGoogleSecrets(storagePath, {
          clientSecret: rawSettings.googleAuth?.clientSecret,
          accessToken: rawSettings.googleAuth?.accessToken,
          refreshToken: rawSettings.googleAuth?.refreshToken,
          expiryDate: rawSettings.googleAuth?.expiryDate
        })
        hasClientSecret = Boolean(migrated.clientSecret)
        const sanitized = normalizeSettings(storagePath, {
          ...rawSettings,
          googleAuth: {
            ...stripGoogleSecrets(rawSettings.googleAuth),
            hasClientSecret
          }
        })
        await withFileLock(settingsPath, async () => {
          await writeJsonAtomic(settingsPath, sanitized)
        })
        return sanitized
      } catch {
        // If local secret store is unavailable (e.g. non-Electron unit test), still never leak secrets.
      }
    } else {
      try {
        const storedSecrets = await readGoogleSecrets(storagePath)
        hasClientSecret = hasClientSecret || Boolean(storedSecrets.clientSecret)
      } catch {
        // Ignore when running outside Electron without a configured test secret store path.
      }
    }

    return normalizeSettings(storagePath, {
      ...rawSettings,
      googleAuth: {
        ...stripGoogleSecrets(rawSettings.googleAuth),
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

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const settingsPath = getSettingsPath(settings.storagePath)
  let hasClientSecret = Boolean(settings.googleAuth?.hasClientSecret)

  if (hasLegacyPlaintextSecrets(settings.googleAuth)) {
    try {
      const stored = await saveGoogleSecrets(settings.storagePath, {
        clientSecret: settings.googleAuth?.clientSecret,
        accessToken: settings.googleAuth?.accessToken,
        refreshToken: settings.googleAuth?.refreshToken,
        expiryDate: settings.googleAuth?.expiryDate
      })
      hasClientSecret = Boolean(stored.clientSecret)
    } catch {
      // Ignore if secret store is unavailable in non-Electron test context.
    }
  } else {
    try {
      const stored = await readGoogleSecrets(settings.storagePath)
      hasClientSecret = hasClientSecret || Boolean(stored.clientSecret)
    } catch {
      // Ignore if secret store is unavailable in non-Electron test context.
    }
  }

  return withFileLock(settingsPath, async () => {
    const normalized = normalizeSettings(settings.storagePath, {
      ...settings,
      googleAuth: {
        ...stripGoogleSecrets(settings.googleAuth),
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
