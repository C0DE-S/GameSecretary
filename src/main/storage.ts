import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IMAGE_FILE, defaultState, normalizeState, referencedImages } from '../shared/state'
import type { AppState, Lang } from '../shared/types'
import { readZip, writeZip } from './zip'

const DATA_FILE = 'data.json'
const KEEP_BACKUPS = 14
const KEEP_EXTRA = 5
const BACKUP_FILE = /^\d{4}-\d\d-\d\d(_\d{6})?\.json$/
const KEEP_UNUSED_IMAGES_MS = 7 * 24 * 60 * 60 * 1000

const isData = (value: unknown): value is { notes: unknown[] } =>
  !!value && typeof value === 'object' && 'notes' in value && Array.isArray(value.notes)

/** Whether the graphics card may be used. This is needed before anything else is loaded. */
export function wantsGpu(dir: string): boolean {
  try {
    const data = JSON.parse(readFileSync(join(dir, DATA_FILE), 'utf8')) as Partial<AppState> | null
    return data?.settings?.gpu === true
  } catch {
    return false
  }
}

export class Storage {
  readonly imageDir: string
  private readonly file: string
  private readonly backup: string
  private readonly backupDir: string

  constructor(readonly dir: string) {
    this.imageDir = join(dir, 'images')
    this.file = join(dir, DATA_FILE)
    this.backup = join(dir, 'data.backup.json')
    this.backupDir = join(dir, 'backups')
    mkdirSync(this.backupDir, { recursive: true })
    mkdirSync(this.imageDir, { recursive: true })
  }

  /** `recovered` is true when the main file was unreadable. */
  load(lang: Lang): { state: AppState; recovered: boolean } {
    const main = this.read(this.file)
    if (main !== undefined) return { state: normalizeState(main, lang), recovered: false }
    const broken = existsSync(this.file)
    // Keep the unreadable file so that nothing is lost for good.
    if (broken) renameSync(this.file, join(this.dir, `data.broken-${Date.now()}.json`))
    const backup = this.read(this.backup)
    return {
      state: backup === undefined ? defaultState(lang) : normalizeState(backup, lang),
      recovered: broken || backup !== undefined
    }
  }

  private read(path: string): unknown {
    try {
      const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
      return isData(value) ? value : undefined
    } catch {
      return undefined
    }
  }

  /** Writes to a temporary file first, so a crash cannot leave half a file. */
  save(state: AppState): void {
    const temp = `${this.file}.tmp`
    writeFileSync(temp, JSON.stringify(state), { flush: true })
    if (existsSync(this.file)) copyFileSync(this.file, this.backup)
    renameSync(temp, this.file)
  }

  /** Copies the data as it is now: once a day, or right away with `extra`. Older copies are removed. */
  keepCopy(now: Date, extra = false): void {
    const two = (n: number): string => String(n).padStart(2, '0')
    const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-')
    const time = extra ? `_${[now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('')}` : ''
    const path = join(this.backupDir, `${day}${time}.json`)
    if (existsSync(path) || this.read(this.file) === undefined) return
    copyFileSync(this.file, path)
    // Counted apart, so that going back and forth does not push out the daily ones.
    const isExtra = (name: string): boolean => name.includes('_')
    const all = this.backups()
    const old = [...all.filter((n) => !isExtra(n)).slice(KEEP_BACKUPS), ...all.filter(isExtra).slice(KEEP_EXTRA)]
    for (const name of old) rmSync(join(this.backupDir, name), { force: true })
  }

  /** The names of the copies, newest first. */
  backups(): string[] {
    return readdirSync(this.backupDir)
      .filter((name) => BACKUP_FILE.test(name))
      .sort()
      .reverse()
  }

  readBackup(name: string, lang: Lang): AppState | null {
    const value = BACKUP_FILE.test(name) ? this.read(join(this.backupDir, name)) : undefined
    return value === undefined ? null : normalizeState(value, lang)
  }

  /** Packs everything into one file, to keep elsewhere or to move to another computer. */
  async exportTo(path: string, state: AppState): Promise<void> {
    const { imageDir } = this
    async function* entries(): AsyncGenerator<[string, Buffer]> {
      yield ['data.json', Buffer.from(JSON.stringify(state))]
      for (const name of referencedImages(state)) {
        const image = await readFile(join(imageDir, name)).catch(() => null)
        if (image) yield [`images/${name}`, image]
      }
    }
    // Finished elsewhere first, so that a full disk does not cost an earlier file of the same name.
    const temp = `${path}.tmp`
    try {
      await writeZip(temp, entries())
      await rename(temp, path)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }

  /** Unpacks such a file. The pictures are added to the ones here, and the rest is returned. */
  async importFrom(path: string, lang: Lang): Promise<AppState> {
    let value: unknown
    await readZip(path, async (names, read) => {
      if (names.includes('data.json')) value = JSON.parse((await read('data.json')).toString('utf8'))
      if (!isData(value)) throw new Error('Not a GameSecretary file')
      for (const name of names) {
        const file = basename(name)
        if (name === `images/${file}` && IMAGE_FILE.test(file)) await writeFile(join(this.imageDir, file), await read(name))
      }
    })
    return normalizeState(value, lang)
  }

  async saveImage(png: Buffer): Promise<string> {
    const file = `${randomUUID()}.png`
    await writeFile(join(this.imageDir, file), png)
    return file
  }

  async removeUnusedImages(state: AppState): Promise<void> {
    const used = referencedImages(state)
    // Going back to a backup should bring its pictures back too.
    for (const name of this.backups()) {
      const text = await readFile(join(this.backupDir, name), 'utf8')
      for (const file of text.match(/[0-9a-f-]{36}\.png/g) ?? []) used.add(file)
    }
    for (const name of await readdir(this.imageDir)) {
      if (!IMAGE_FILE.test(name) || used.has(name)) continue
      const path = join(this.imageDir, name)
      if (Date.now() - (await stat(path)).mtimeMs > KEEP_UNUSED_IMAGES_MS) await unlink(path)
    }
  }
}
