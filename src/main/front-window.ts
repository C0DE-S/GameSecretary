import { createRequire } from 'node:module'
import type { FrontWindow } from '../shared/game'

type Handle = number | bigint
interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface FrontWindowInfo extends Omit<FrontWindow, 'fullscreen'> {
  /** In physical pixels. */
  rect: Rect
}

/**
 * Asks Windows about the window in front. It only reads what Task Manager can also see and never
 * touches the game's process.
 */
export interface FrontWindowApi {
  /** Remembers which window has the keyboard, so that closing the overlay can give it back. */
  remember(): void
  /** Windows does not do this by itself when an always-on-top window is hidden. */
  restore(): void
  /** The window in front, or null when it is this app's own or has not changed since the last call. */
  changed(): FrontWindowInfo | null
}

const QUERY_LIMITED_INFORMATION = 0x1000
const PATH_LENGTH = 1024

function loadWindows(): FrontWindowApi {
  const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  koffi.struct('RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' })
  // Handles are passed as integers: they are only compared and handed back.
  const getForeground = user32.func('intptr_t __stdcall GetForegroundWindow()')
  const setForeground = user32.func('bool __stdcall SetForegroundWindow(intptr_t window)')
  const isWindow = user32.func('bool __stdcall IsWindow(intptr_t window)')
  const getProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t window, _Out_ uint32_t *id)')
  const getText = user32.func('int __stdcall GetWindowTextW(intptr_t window, _Out_ uint16_t *text, int length)')
  const getRect = user32.func('bool __stdcall GetWindowRect(intptr_t window, _Out_ RECT *rect)')
  const openProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t id)')
  const getPath = kernel32.func(
    'bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, _Out_ uint16_t *path, _Inout_ uint32_t *length)'
  )
  const closeHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)')

  const processOf = (window: Handle): number => {
    const id = [0]
    getProcessId(window, id)
    return id[0]
  }
  const pathOf = (id: number): string => {
    const process = openProcess(QUERY_LIMITED_INFORMATION, false, id) as Handle
    if (!process) return ''
    try {
      const text = new Uint16Array(PATH_LENGTH)
      const length = [PATH_LENGTH]
      return getPath(process, 0, text, length) ? String.fromCharCode(...text.subarray(0, length[0])) : ''
    } finally {
      closeHandle(process)
    }
  }

  let previous: Handle = 0
  let lastSeen = ''
  return {
    remember() {
      const window = getForeground() as Handle
      if (window && processOf(window) !== process.pid) previous = window
    },
    restore() {
      if (previous && isWindow(previous)) setForeground(previous)
      previous = 0
    },
    changed() {
      const window = getForeground() as Handle
      const id = window ? processOf(window) : 0
      if (!id || id === process.pid) return null
      const rect = {} as Rect
      if (!getRect(window, rect)) return null
      // A game may start in a small window and fill the screen later, so its size counts as a change.
      const seen = `${window} ${id} ${Object.values(rect).join(' ')}`
      if (seen === lastSeen) return null
      lastSeen = seen
      const text = new Uint16Array(256)
      const length = getText(window, text, text.length) as number
      return { path: pathOf(id), title: String.fromCharCode(...text.subarray(0, length)), rect }
    }
  }
}

const nothing: FrontWindowApi = { remember: () => undefined, restore: () => undefined, changed: () => null }

export function createFrontWindow(): FrontWindowApi {
  if (process.platform !== 'win32') return nothing
  try {
    return loadWindows()
  } catch (error) {
    console.error('Window handling is unavailable', error)
    return nothing
  }
}
