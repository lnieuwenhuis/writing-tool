import { spawn, execFileSync } from 'node:child_process'
import { existsSync, cpSync, readFileSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const [, , command = 'dev'] = process.argv
const childEnv = { ...process.env }
const require = createRequire(import.meta.url)
const electronVitePackagePath = require.resolve('electron-vite/package.json')
const electronViteCliPath = join(dirname(electronVitePackagePath), 'bin', 'electron-vite.js')
const packageJson = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8'))
const appName = packageJson.productName ?? packageJson.name ?? 'WritingTool'
const appBundleId = 'com.larsnieuwenhuis.writingtool'
const electronPackagePath = require.resolve('electron/package.json')
const electronPackageDir = dirname(electronPackagePath)
const electronDistPath = join(electronPackageDir, 'dist')
const overrideDistPath = join(process.cwd(), '.electron-dev-dist')

delete childEnv.ELECTRON_RUN_AS_NODE

if (process.platform === 'darwin') {
  prepareMacDevElectronBundle()
  childEnv.ELECTRON_OVERRIDE_DIST_PATH = overrideDistPath
}

const child = spawn(process.execPath, [electronViteCliPath, command], {
  stdio: 'inherit',
  env: childEnv
})

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }

  process.exit(code ?? 0)
})

function prepareMacDevElectronBundle() {
  const sourceAppPath = join(electronDistPath, 'Electron.app')
  const targetAppPath = join(overrideDistPath, 'Electron.app')
  const targetPlistPath = join(targetAppPath, 'Contents', 'Info.plist')
  const targetIconPath = join(targetAppPath, 'Contents', 'Resources', 'electron.icns')
  const sourceIconPath = join(process.cwd(), 'build', 'icon.icns')
  const stampPath = join(overrideDistPath, '.branding-stamp')
  const stamp = [
    appName,
    appBundleId,
    statSafeMtime(join(sourceAppPath, 'Contents', 'Info.plist')),
    statSafeMtime(sourceIconPath)
  ].join('|')

  if (!existsSync(targetAppPath)) {
    cpSync(electronDistPath, overrideDistPath, { recursive: true })
  }

  const previousStamp = existsSync(stampPath) ? readFileSync(stampPath, 'utf-8') : ''
  if (previousStamp === stamp) {
    return
  }

  if (!existsSync(targetAppPath)) {
    cpSync(electronDistPath, overrideDistPath, { recursive: true })
  }

  if (existsSync(sourceIconPath)) {
    copyFileSync(sourceIconPath, targetIconPath)
  }

  setPlistValue(targetPlistPath, 'CFBundleName', appName)
  setPlistValue(targetPlistPath, 'CFBundleDisplayName', appName)
  setPlistValue(targetPlistPath, 'CFBundleIdentifier', appBundleId)
  setPlistValue(targetPlistPath, 'CFBundleIconFile', 'electron.icns')

  writeFileSync(stampPath, stamp, 'utf-8')
}

function setPlistValue(plistPath, key, value) {
  execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :${key} ${value}`, plistPath], {
    stdio: 'ignore'
  })
}

function statSafeMtime(path) {
  if (!existsSync(path)) {
    return 'missing'
  }

  return String(statSync(path).mtimeMs)
}
