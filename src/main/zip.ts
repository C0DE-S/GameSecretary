import { open, readFile } from 'node:fs/promises'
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

/** Reads a ZIP file, also one that another program packed again. Throws when it is damaged. */
export async function readZip(path: string): Promise<Map<string, () => Buffer>> {
  const zip = await readFile(path)
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0) throw new Error('Not a ZIP file')
  const files = new Map<string, () => Buffer>()
  let at = zip.readUInt32LE(end + 16)
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    if (zip.readUInt32LE(at) !== CENTRAL) throw new Error('Damaged ZIP file')
    const [method, crc, packed, size] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24)]
    const [nameLength, extra, comment, start] = [zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)]
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    files.set(name, () => {
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28)
      const raw = zip.subarray(from, from + packed)
      const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) })
      if (crc32(data) !== crc) throw new Error(`Damaged file: ${name}`)
      return data
    })
    at += 46 + nameLength + extra + comment
  }
  return files
}
