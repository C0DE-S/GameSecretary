import { open } from 'node:fs/promises'
import { crc32, inflateRawSync } from 'node:zlib'

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const UTF8 = 0x0800
/** 1980-01-01, the earliest date a ZIP file can hold. */
const DATE = 0x21

/**
 * Writes files into a plain ZIP file, one at a time so that many screenshots do not fill the memory.
 * They are stored as they are, since pictures are compressed already.
 */
export async function writeZip(path: string, entries: AsyncIterable<[name: string, data: Buffer]>): Promise<void> {
  const file = await open(path, 'w')
  try {
    const directory: Buffer[] = []
    let offset = 0
    for await (const [name, data] of entries) {
      const encoded = Buffer.from(name)
      const crc = crc32(data)
      const local = Buffer.alloc(30)
      local.writeUInt32LE(LOCAL, 0)
      local.writeUInt16LE(20, 4)
      local.writeUInt16LE(UTF8, 6)
      local.writeUInt16LE(DATE, 12)
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(data.length, 18)
      local.writeUInt32LE(data.length, 22)
      local.writeUInt16LE(encoded.length, 26)
      const central = Buffer.alloc(46)
      central.writeUInt32LE(CENTRAL, 0)
      central.writeUInt16LE(20, 4)
      // From the version needed to the length of the name, both headers hold the same.
      local.copy(central, 6, 4, 28)
      central.writeUInt32LE(offset, 42)
      directory.push(central, encoded)
      await file.writeFile(Buffer.concat([local, encoded, data]))
      offset += local.length + encoded.length + data.length
    }
    const list = Buffer.concat(directory)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(END, 0)
    end.writeUInt16LE(directory.length / 2, 8)
    end.writeUInt16LE(directory.length / 2, 10)
    end.writeUInt32LE(list.length, 12)
    end.writeUInt32LE(offset, 16)
    await file.writeFile(Buffer.concat([list, end]))
    await file.sync()
  } finally {
    await file.close()
  }
}

/**
 * Opens a ZIP file, also one that another program packed again. Files are read one at a time.
 * Throws when it is damaged.
 */
export async function readZip(path: string, use: (names: string[], read: (name: string) => Promise<Buffer>) => Promise<void>): Promise<void> {
  const file = await open(path)
  const part = async (from: number, length: number): Promise<Buffer> => {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(length), 0, length, from)
    if (bytesRead < length) throw new Error('Damaged ZIP file')
    return buffer
  }
  try {
    const { size: total } = await file.stat()
    // The end record is followed by a comment of at most 64 KB.
    const tail = await part(Math.max(0, total - 65_557), Math.min(total, 65_557))
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
    if (end < 0) throw new Error('Not a ZIP file')
    const list = await part(tail.readUInt32LE(end + 16), Math.min(total, tail.readUInt32LE(end + 12)))
    const files = new Map<string, { method: number; crc: number; packed: number; size: number; start: number }>()
    let at = 0
    for (let i = tail.readUInt16LE(end + 10); i > 0; i--) {
      if (list.readUInt32LE(at) !== CENTRAL) throw new Error('Damaged ZIP file')
      const [nameLength, extra, comment] = [28, 30, 32].map((n) => list.readUInt16LE(at + n))
      const [crc, packed, size, start] = [16, 20, 24, 42].map((n) => list.readUInt32LE(at + n))
      files.set(list.toString('utf8', at + 46, at + 46 + nameLength), { method: list.readUInt16LE(at + 10), crc, packed, size, start })
      at += 46 + nameLength + extra + comment
    }
    await use([...files.keys()], async (name) => {
      const { method, crc, packed, size, start } = files.get(name)!
      const header = await part(start, 30)
      const raw = await part(start + 30 + header.readUInt16LE(26) + header.readUInt16LE(28), Math.min(total, packed))
      const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) })
      if (crc32(data) !== crc) throw new Error(`Damaged file: ${name}`)
      return data
    })
  } finally {
    await file.close()
  }
}
