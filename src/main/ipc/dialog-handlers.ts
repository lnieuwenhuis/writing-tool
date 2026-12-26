import { dialog, shell } from 'electron'
import type { IpcMain } from 'electron'
import { assertOptionalString } from '../security/ipc-validation'
import { assertAllowedExternalUrl } from '../security/url-validation'
import { markSetupIncomplete } from '../storage/settings-storage'

export function registerDialogHandlers(ipcMain: IpcMain): void {
  ipcMain.handle('workspace:pick-folder', async (_event, defaultPath?: unknown) => {
    const validatedDefaultPath = assertOptionalString(defaultPath, 'defaultPath', 4096)
    const result = await dialog.showOpenDialog({
      title: 'Choose a WritingTool storage folder',
      defaultPath: validatedDefaultPath,
      properties: ['openDirectory', 'createDirectory']
    })

    if (result.canceled || result.filePaths.length === 0) {
      return null
    }

    return result.filePaths[0]
  })

  ipcMain.handle('workspace:open-external', async (_event, url: unknown) => {
    const safeUrl = assertAllowedExternalUrl(String(url ?? ''))
    await shell.openExternal(safeUrl)
  })

  ipcMain.handle('workspace:rerun-setup', async () => {
    await markSetupIncomplete()
  })
}
