import { ipcMain } from 'electron'
import { registerDialogHandlers } from './dialog-handlers'
import { registerFileHandlers } from './file-handlers'

export function registerIpcHandlers(): void {
  registerDialogHandlers(ipcMain)
  registerFileHandlers(ipcMain)
}
