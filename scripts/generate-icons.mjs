import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'

const execFileAsync = promisify(execFile)

const repoRoot = path.resolve(new URL('..', import.meta.url).pathname)
const sourceSvgPath = path.join(repoRoot, 'resources', 'logo.svg')
const runtimePngPath = path.join(repoRoot, 'resources', 'icon.png')
const buildDir = path.join(repoRoot, 'build')
const buildPngPath = path.join(buildDir, 'icon.png')
const buildIcnsPath = path.join(buildDir, 'icon.icns')
const buildIcoPath = path.join(buildDir, 'icon.ico')
const nsisIconPaths = [
  path.join(buildDir, 'installerIcon.ico'),
  path.join(buildDir, 'uninstallerIcon.ico'),
  path.join(buildDir, 'installerHeaderIcon.ico')
]

const macIconsetFiles = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
]

const windowsIconSizes = [16, 24, 32, 48, 64, 128, 256]

async function main() {
  const svg = await fs.readFile(sourceSvgPath, 'utf8')
  await fs.mkdir(buildDir, { recursive: true })

  const basePng = renderSvg(svg, 1024)
  await fs.writeFile(runtimePngPath, basePng)
  await fs.writeFile(buildPngPath, basePng)

  const iconsetParentDir = await fs.mkdtemp(path.join(os.tmpdir(), 'writing-tool-iconset-'))
  const iconsetDir = path.join(iconsetParentDir, 'WritingTool.iconset')
  const icoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'writing-tool-ico-'))

  try {
    await fs.mkdir(iconsetDir, { recursive: true })

    for (const [fileName, size] of macIconsetFiles) {
      await fs.writeFile(path.join(iconsetDir, fileName), renderSvg(svg, size))
    }

    await execFileAsync('iconutil', ['-c', 'icns', iconsetDir, '-o', buildIcnsPath])

    const icoPngPaths = []
    for (const size of windowsIconSizes) {
      const filePath = path.join(icoDir, `icon-${size}.png`)
      await fs.writeFile(filePath, renderSvg(svg, size))
      icoPngPaths.push(filePath)
    }

    const icoBuffer = await pngToIco(icoPngPaths)
    await fs.writeFile(buildIcoPath, icoBuffer)
    await Promise.all(nsisIconPaths.map((filePath) => fs.writeFile(filePath, icoBuffer)))
  } finally {
    await fs.rm(iconsetParentDir, { recursive: true, force: true })
    await fs.rm(icoDir, { recursive: true, force: true })
  }
}

function renderSvg(svg, size) {
  const resvg = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: size
    }
  })

  return resvg.render().asPng()
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
