export type ThemeMode = 'light' | 'dark' | 'system'

export interface GoogleAuthState {
  connected: boolean
  email?: string
  clientId?: string
  hasClientSecret?: boolean
  clientSecret?: string
  accessToken?: string
  refreshToken?: string
  expiryDate?: number
  grantedScopes?: string[]
}

export interface AppSettings {
  storagePath: string
  theme: ThemeMode
  fontSize: number
  fontFamily: string
  autoSaveIntervalMs: number
  dailyWordCountGoal: number
  showRightPanel: boolean
  rightPanelWidthPx: number
  leftSidebarWidthPx: number
  focusModeEnabled: boolean
  hasCompletedSetup: boolean
  googleAuth?: GoogleAuthState
}

export interface LocalBootstrapState {
  storagePathOverride?: string
  hasCompletedSetup?: boolean
  manualStoragePath?: boolean
  windowState?: {
    width: number
    height: number
    x?: number
    y?: number
    isMaximized?: boolean
  }
}

export interface DriveDetectionResult {
  found: boolean
  drivePath?: string
  writingFolderExists?: boolean
  email?: string
  suggestedStoragePath?: string
}

export interface SetupStorageInput {
  storagePath: string
  manualStoragePath?: boolean
}
