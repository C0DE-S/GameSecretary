import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IMAGE_FILE, defaultState, normalizeState, referencedImages } from '../shared/state'
import type { AppState, Lang } from '../shared/types'

const KEEP_UNUSED_IMAGES_MS = 7 * 24 * 60 * 60 * 1000

export class Storage {
  readonly imageDir: string
  private readonly file: string
  private readonly backup: string

  constructor(readonly dir: string) {
    this.imageDir = join(dir, 'images')
    this.file = join(dir, 'data.json')
    this.backup = join(dir, 'data.backup.json')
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
      return value && typeof value === 'object' && 'notes' in value && Array.isArray(value.notes) ? value : undefined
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

  async saveImage(png: Buffer): Promise<string> {
    const file = `${randomUUID()}.png`
    await writeFile(join(this.imageDir, file), png)
    return file
  }

  async removeUnusedImages(state: AppState): Promise<void> {
    const used = referencedImages(state)
    for (const name of await readdir(this.imageDir)) {
      if (!IMAGE_FILE.test(name) || used.has(name)) continue
      const path = join(this.imageDir, name)
      if (Date.now() - (await stat(path)).mtimeMs > KEEP_UNUSED_IMAGES_MS) await unlink(path)
    }
  }
}
