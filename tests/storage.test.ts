import { mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Storage } from '../src/main/storage'
import { defaultState, normalizeState } from '../src/shared/state'
import type { AppState } from '../src/shared/types'

let dir: string
let storage: Storage
const withTodo = (title: string): AppState => ({
  ...defaultState('ja'),
  todoLists: [{ id: 't', notebookId: '', title, items: [{ id: 'i', text: 'x', done: true }], updatedAt: 1, repeat: null, resetAt: 0 }]
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gs-'))
  storage = new Storage(dir)
})

describe('Storage', () => {
  it('starts empty and round-trips', () => {
    expect(storage.load('ja')).toEqual({ state: defaultState('ja'), recovered: false })
    storage.save(withTodo('a'))
    expect(storage.load('ja')).toEqual({ state: withTodo('a'), recovered: false })
  })

  it('falls back to the backup and keeps the broken file', () => {
    storage.save(withTodo('old'))
    storage.save(withTodo('new'))
    writeFileSync(join(dir, 'data.json'), '{"notes": [')
    const { state, recovered } = storage.load('ja')
    expect(recovered).toBe(true)
    expect(state.todoLists[0].title).toBe('old')
    const broken = readdirSync(dir).find((f) => f.startsWith('data.broken-'))
    expect(readFileSync(join(dir, broken!), 'utf8')).toBe('{"notes": [')
  })

  it('removes only old images that no note uses', async () => {
    const used = await storage.saveImage(Buffer.from('a'))
    const unused = await storage.saveImage(Buffer.from('b'))
    const recent = await storage.saveImage(Buffer.from('c'))
    for (const f of [used, unused]) utimesSync(join(storage.imageDir, f), 0, 0)
    const state = normalizeState(
      { notes: [{ id: 'n', elements: [{ id: 'e', type: 'image', file: used, w: 10, h: 10 }] }] },
      'ja'
    )
    await storage.removeUnusedImages(state)
    expect(readdirSync(storage.imageDir).sort()).toEqual([used, recent].sort())
  })
})

describe('backups', () => {
  const at = (day: number, hour = 12): Date => new Date(2026, 0, day, hour)

  it('keeps one copy a day, and only the latest', () => {
    storage.keepCopy(at(1))
    expect(storage.backups()).toEqual([])
    for (let day = 1; day <= 20; day++) {
      storage.save(withTodo(`day ${day}`))
      storage.keepCopy(at(day))
      storage.keepCopy(at(day, 18))
    }
    expect(storage.backups()).toHaveLength(14)
    expect(storage.backups()[0]).toBe('2026-01-20.json')
    expect(storage.readBackup('2026-01-10.json', 'ja')?.todoLists[0].title).toBe('day 10')
    expect(storage.readBackup('../data.json', 'ja')).toBeNull()
  })

  it('moves everything to another computer in one file', async () => {
    const image = await storage.saveImage(Buffer.from('picture'))
    const state = normalizeState(
      { ...withTodo('旅の支度'), notes: [{ id: 'n', elements: [{ id: 'e', type: 'image', file: image, w: 10, h: 10 }] }] },
      'ja'
    )
    const path = join(dir, 'export.zip')
    await storage.exportTo(path, state)
    const other = new Storage(mkdtempSync(join(tmpdir(), 'gs-')))
    expect(await other.importFrom(path, 'ja')).toEqual(state)
    expect(readFileSync(join(other.imageDir, image), 'utf8')).toBe('picture')
  })

  it('refuses a damaged file and one of another program', async () => {
    const path = join(dir, 'export.zip')
    await storage.exportTo(path, withTodo('a'))
    const zip = readFileSync(path)
    zip[60] ^= 1
    writeFileSync(path, zip)
    await expect(storage.importFrom(path, 'ja')).rejects.toThrow()
    writeFileSync(path, 'hello')
    await expect(storage.importFrom(path, 'ja')).rejects.toThrow()
  })
})

describe('normalizeState', () => {
  it('moves the contents of a missing notebook to the shared one', () => {
    const state = normalizeState(
      {
        notebooks: [{ id: 'a', name: 'A', games: ['store:a', 1] }],
        currentNotebookId: 'gone',
        notes: [{ id: '1', notebookId: 'a' }, { id: '2', notebookId: 'gone' }, { id: '3' }]
      },
      'ja'
    )
    expect(state.notebooks).toEqual([{ id: 'a', name: 'A', games: ['store:a'] }])
    expect(state.currentNotebookId).toBe('')
    expect(state.notes.map((n) => n.notebookId)).toEqual(['a', '', ''])
  })

  it('drops damaged parts and keeps the rest', () => {
    const state = normalizeState(
      {
        notes: [
          { id: 'n', title: 5, elements: [null, { id: 'x', type: 'image', file: '../../etc/passwd' }, { id: 't', type: 'text', text: 'ok' }] },
          'junk'
        ],
        widgets: [{ id: 'w', kind: 'note', refId: 'gone' }, { id: 'c', kind: 'calc', opacity: 9 }],
        settings: { scale: 'big', theme: '"]{}', hotkeys: { toggle: 'F8' } }
      },
      'en'
    )
    expect(state.notes).toHaveLength(1)
    expect(state.notes[0].elements.map((e) => e.id)).toEqual(['t'])
    expect(state.widgets.map((w) => [w.id, w.opacity])).toEqual([['c', 1]])
    expect(state.settings.scale).toBe(1)
    expect(state.settings.theme).toBe('secretary-dark')
    expect(state.settings.hotkeys.toggle).toBe('F8')
    expect(state.settings.hotkeys.newNote).toBe('Control+Alt+N')
    // A default that came with a later version does not take a key the user had given to something else.
    const { hotkeys } = normalizeState({ settings: { hotkeys: { toggle: 'Control+Alt+C' } } }, 'en').settings
    expect([hotkeys.toggle, hotkeys.counterUp, hotkeys.timer]).toEqual(['Control+Alt+C', '', 'Control+Alt+T'])
  })
})
