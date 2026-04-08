import { homedir } from 'os'
import { join } from 'path'
import type { DriveDetectionResult } from '@shared/types'
import { fileExists, listDirectoryEntries } from './storage-engine'

export async function detectGoogleDrive(): Promise<DriveDetectionResult> {
  if (process.platform === 'darwin') {
    return detectGoogleDriveOnMac()
  }

  if (process.platform === 'win32') {
    return detectGoogleDriveOnWindows()
  }

  return { found: false }
}

export function getDetectedStoragePath(result: DriveDetectionResult): string | undefined {
  if (!result.drivePath) {
    return undefined
  }

  return join(result.drivePath, 'Writing', 'WritingTool')
}

async function detectGoogleDriveOnMac(): Promise<DriveDetectionResult> {
  const cloudStorageDir = join(homedir(), 'Library', 'CloudStorage')
  if (!(await fileExists(cloudStorageDir))) {
    return { found: false }
  }

  const entries = await listDirectoryEntries(cloudStorageDir)
  const driveFolder = entries.find((entry) => entry.startsWith('GoogleDrive-'))

  if (!driveFolder) {
    return { found: false }
  }

  const email = driveFolder.slice('GoogleDrive-'.length)
  const drivePath = join(cloudStorageDir, driveFolder, 'My Drive')
  const writingFolderExists = await fileExists(join(drivePath, 'Writing'))

  return {
    found: true,
    drivePath,
    writingFolderExists,
    email,
    suggestedStoragePath: getDetectedStoragePath({
      found: true,
      drivePath,
      writingFolderExists,
      email
    })
  }
}

async function detectGoogleDriveOnWindows(): Promise<DriveDetectionResult> {
  const driveLetters = 'GHIJKLMNOPQRSTUVWXYZ'.split('')

  for (const letter of driveLetters) {
    const drivePath = `${letter}:\\My Drive`
    if (await fileExists(drivePath)) {
      const writingFolderExists = await fileExists(join(drivePath, 'Writing'))
      return {
        found: true,
        drivePath,
        writingFolderExists,
        suggestedStoragePath: getDetectedStoragePath({
          found: true,
          drivePath,
          writingFolderExists
        })
      }
    }
  }

  return { found: false }
}
