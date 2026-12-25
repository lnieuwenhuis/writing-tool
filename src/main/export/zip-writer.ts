import { deflateRawSync } from 'node:zlib'

export interface ZipEntryInput {
  name: string
  data: Buffer | string
  compression?: 'store' | 'deflate'
}

const CRC32_TABLE = buildCrc32Table()

export function createZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf-8')
    const rawData = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf-8') : entry.data
    const crc = computeCrc32(rawData)
    const useStore = entry.compression === 'store'
    const compressedData = useStore ? rawData : deflateRawSync(rawData, { level: 6 })
    const compressionMethod = useStore ? 0 : 8
    const flags = 0x0800 // UTF-8 file name encoding

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0) // Local file header signature
    localHeader.writeUInt16LE(20, 4) // Version needed to extract (2.0)
    localHeader.writeUInt16LE(flags, 6)
    localHeader.writeUInt16LE(compressionMethod, 8)
    localHeader.writeUInt16LE(0, 10) // Mod time (00:00:00)
    localHeader.writeUInt16LE(0x0021, 12) // Valid DOS mod date (1980-01-01)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressedData.length, 18)
    localHeader.writeUInt32LE(rawData.length, 22)
    localHeader.writeUInt16LE(nameBytes.length, 26)
    localHeader.writeUInt16LE(0, 28) // Extra field length

    localParts.push(localHeader, nameBytes, compressedData)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0) // Central directory signature
    centralHeader.writeUInt16LE(20, 4) // Version made by
    centralHeader.writeUInt16LE(20, 6) // Version needed
    centralHeader.writeUInt16LE(flags, 8)
    centralHeader.writeUInt16LE(compressionMethod, 10)
    centralHeader.writeUInt16LE(0, 12) // Mod time (00:00:00)
    centralHeader.writeUInt16LE(0x0021, 14) // Valid DOS mod date (1980-01-01)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressedData.length, 20)
    centralHeader.writeUInt32LE(rawData.length, 24)
    centralHeader.writeUInt16LE(nameBytes.length, 28)
    centralHeader.writeUInt16LE(0, 30) // Extra length
    centralHeader.writeUInt16LE(0, 32) // Comment length
    centralHeader.writeUInt16LE(0, 34) // Disk number
    centralHeader.writeUInt16LE(0, 36) // Internal attrs
    centralHeader.writeUInt32LE(0, 38) // External attrs
    centralHeader.writeUInt32LE(offset, 42) // Local header offset

    centralParts.push(centralHeader, nameBytes)
    offset += localHeader.length + nameBytes.length + compressedData.length
  }

  const centralDirBuffer = Buffer.concat(centralParts)
  const endOfCentralDir = Buffer.alloc(22)
  endOfCentralDir.writeUInt32LE(0x06054b50, 0) // End of central directory signature
  endOfCentralDir.writeUInt16LE(0, 4) // Disk number
  endOfCentralDir.writeUInt16LE(0, 6) // Disk with central dir
  endOfCentralDir.writeUInt16LE(entries.length, 8)
  endOfCentralDir.writeUInt16LE(entries.length, 10)
  endOfCentralDir.writeUInt32LE(centralDirBuffer.length, 12)
  endOfCentralDir.writeUInt32LE(offset, 16)
  endOfCentralDir.writeUInt16LE(0, 20) // Comment length

  return Buffer.concat([...localParts, centralDirBuffer, endOfCentralDir])
}

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
}

function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}
