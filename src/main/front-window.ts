import { createRequire } from 'node:module'
import type { FrontWindow } from '../shared/game'

type Handle = number | bigint
export interface Rect {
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
  /** Who has the keyboard: the given window, another one, or none, as for a moment while Windows switches. */
  keyboardAt(handle: Buffer): 'here' | 'elsewhere' | 'nowhere'
  /** The window in front, or null when it is this app's own or has not changed since the last call. */
  changed(): FrontWindowInfo | null
  /** Where the window in front is, in physical pixels, when it belongs to another program. */
  otherApp(): Rect | null
  /** Whether the program in front lies above the given window. Other overlays do not count. */
  isAbove(handle: Buffer): boolean
  /** Whether the taskbar can be seen at one of these places, given in physical pixels. */
  taskbarAt(points: { x: number; y: number }[]): boolean
  /** Whether a key, given by its Windows number, is being held down. */
  isKeyDown(key: number): boolean
}

/** Helpers of Windows that work on top of the overlay, so they are no reason to close it. */
const HELPERS = /[\\/](snippingtool|screenclippinghost|textinputhost)\.exe$/i
/** Discord shows its overlay in a window of its own, which is meant to be on top while it is used. */
const OVERLAYS = /[\\/]discord\w*\.exe$/i
const ROOT = 2
const NEXT_BELOW = 2

const QUERY_LIMITED_INFORMATION = 0x1000
const PATH_LENGTH = 1024

function loadWindows(): FrontWindowApi {
  const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  koffi.struct('RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' })
  koffi.struct('POINT', { x: 'int32_t', y: 'int32_t' })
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
  const getWindow = user32.func('intptr_t __stdcall GetWindow(intptr_t window, uint32_t which)')
  const windowAt = user32.func('intptr_t __stdcall WindowFromPoint(POINT point)')
  const getAncestor = user32.func('intptr_t __stdcall GetAncestor(intptr_t window, uint32_t kind)')
  const getClass = user32.func('int __stdcall GetClassNameW(intptr_t window, _Out_ uint16_t *name, int length)')
  const getKeyState = user32.func('int16_t __stdcall GetAsyncKeyState(int key)')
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

  const textOf = (read: typeof getText, window: Handle): string => {
    const text = new Uint16Array(256)
    return String.fromCharCode(...text.subarray(0, read(window, text, text.length) as number))
  }

  let previous: Handle = 0
  let lastSeen = ''
  return {
    remember() {
      const window = getForeground() as Handle
      if (window && processOf(window) !== process.pid) previous = window
    },
    restore() {
      // Kept for the next time: right after closing, Windows may name no window at all.
      if (previous && isWindow(previous)) setForeground(previous)
    },
    keyboardAt(handle) {
      const window = getForeground() as Handle
      if (!window) return 'nowhere'
      return BigInt(window) === handle.readBigInt64LE() ? 'here' : 'elsewhere'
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
      return { path: pathOf(id), title: textOf(getText, window), rect }
    },
    otherApp() {
      const window = getForeground() as Handle
      const id = window ? processOf(window) : 0
      if (!id || id === process.pid) return null
      const path = pathOf(id)
      // The dialogs for choosing a file run in a second process of this app.
      if (path.toLowerCase() === process.execPath.toLowerCase() || HELPERS.test(path)) return null
      const rect = {} as Rect
      return getRect(window, rect) ? rect : null
    },
    isAbove(handle) {
      const target = handle.readBigInt64LE()
      const front = getForeground() as Handle
      const id = front ? processOf(front) : 0
      if (!id || id === process.pid) return false
      let window = front
      while (window && BigInt(window) !== target) window = getWindow(window, NEXT_BELOW) as Handle
      if (!window) return false
      const path = pathOf(id)
      return !HELPERS.test(path) && !OVERLAYS.test(path)
    },
    taskbarAt(points) {
      return points.some((point) => {
        const window = windowAt(point) as Handle
        return /^Shell_(Secondary)?TrayWnd$/.test(window ? textOf(getClass, getAncestor(window, ROOT) as Handle) : '')
      })
    },
    isKeyDown: (key) => (getKeyState(key) as number) < 0
  }
}

const nothing: FrontWindowApi = {
  remember: () => undefined,
  restore: () => undefined,
  keyboardAt: () => 'elsewhere',
  changed: () => null,
  otherApp: () => null,
  isAbove: () => false,
  taskbarAt: () => true,
  isKeyDown: () => false
}

export function createFrontWindow(): FrontWindowApi {
  if (process.platform !== 'win32') return nothing
  try {
    return loadWindows()
  } catch (error) {
    console.error('Window handling is unavailable', error)
    return nothing
  }
}
