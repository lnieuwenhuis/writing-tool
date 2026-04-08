import { dialog, shell } from 'electron'
import type { IpcMain } from 'electron'
import { markSetupIncomplete } from '../storage/settings-storage'

export function registerDialogHandlers(ipcMain: IpcMain): void {
  ipcMain.handle('workspace:pick-folder', async (_event, defaultPath?: string) => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a WritingTool storage folder',
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })

    if (result.canceled || result.filePaths.length === 0) {
      return null
    }

    return result.filePaths[0]
  })

  ipcMain.handle('workspace:open-external', async (_event, url: string) => {
    await shell.openExternal(url)
  })

  ipcMain.handle('workspace:rerun-setup', async () => {
    await markSetupIncomplete()
  })
}
