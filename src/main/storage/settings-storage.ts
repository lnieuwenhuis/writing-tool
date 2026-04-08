import { app } from 'electron'
import { basename, join } from 'path'
import { BASE_APP_SETTINGS } from '@shared/types'
import type { AppSettings, DriveDetectionResult, LocalBootstrapState, SetupStorageInput } from '@shared/types'
import { detectGoogleDrive, getDetectedStoragePath } from './drive-detector'
import { ensureDir, fileExists, readJson, writeJsonAtomic } from './storage-engine'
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
  await ensureDir(app.getPath('userData'))
  await writeJsonAtomic(bootstrapPath, state)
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

  const settings = await readJson<AppSettings>(settingsPath)
  return normalizeSettings(settingsPath, settings)
}

export function createDefaultSettings(storagePath: string): AppSettings {
  return {
    storagePath,
    ...BASE_APP_SETTINGS,
    hasCompletedSetup: true
  }
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const normalized = normalizeSettings(getSettingsPath(settings.storagePath), settings)
  await writeJsonAtomic(getSettingsPath(settings.storagePath), normalized)
  return normalized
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

  const bootstrap = await readBootstrapState()
  await writeBootstrapState({
    ...bootstrap,
    storagePathOverride: normalizedStoragePath,
    manualStoragePath: input.manualStoragePath ?? false,
    hasCompletedSetup: true
  })

  return nextSettings
}

export async function loadBootstrapContext(): Promise<{
  bootstrap: LocalBootstrapState
  driveDetection: DriveDetectionResult
  settings?: AppSettings
  setupCompleted: boolean
}> {
  const bootstrap = await readBootstrapState()
  const driveDetection = await detectGoogleDrive()
  const storagePath = await resolveStoragePath(bootstrap, driveDetection)
  if (storagePath && bootstrap.storagePathOverride && storagePath !== bootstrap.storagePathOverride) {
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

    await writeBootstrapState({
      ...bootstrap,
      storagePathOverride: storagePath
    })
  }
  const settings = storagePath ? await loadSettings(storagePath) : undefined
  const setupCompleted = Boolean(settings?.hasCompletedSetup || bootstrap.hasCompletedSetup)

  return {
    bootstrap,
    driveDetection,
    settings,
    setupCompleted
  }
}

export async function markSetupIncomplete(): Promise<void> {
  const bootstrap = await readBootstrapState()
  await writeBootstrapState({
    ...bootstrap,
    hasCompletedSetup: false
  })

  const storagePath = bootstrap.storagePathOverride
  if (!storagePath) {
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

function normalizeSettings(_settingsPath: string, settings: AppSettings): AppSettings {
  return {
    ...BASE_APP_SETTINGS,
    ...settings,
    storagePath: settings.storagePath,
    googleAuth: {
      connected: settings.googleAuth?.connected ?? false,
      email: settings.googleAuth?.email,
      clientId: settings.googleAuth?.clientId,
      clientSecret: settings.googleAuth?.clientSecret,
      accessToken: settings.googleAuth?.accessToken,
      refreshToken: settings.googleAuth?.refreshToken,
      expiryDate: settings.googleAuth?.expiryDate,
      grantedScopes: settings.googleAuth?.grantedScopes
    }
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
