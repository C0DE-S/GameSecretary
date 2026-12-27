import { createRequire } from 'node:module'

/**
 * Remembers which window had the keyboard, so that closing the overlay can give it back.
 * Windows does not do this by itself when an always-on-top window is hidden.
 */
interface Foreground {
  remember(own: Buffer): void
  restore(): void
}

function loadWindows(): Foreground {
  const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
  const user32 = koffi.load('user32.dll')
  // Window handles are passed as integers: they are only compared and handed back.
  const getForeground = user32.func('intptr_t __stdcall GetForegroundWindow()')
  const setForeground = user32.func('bool __stdcall SetForegroundWindow(intptr_t window)')
  const isWindow = user32.func('bool __stdcall IsWindow(intptr_t window)')
  let previous: number | bigint = 0
  return {
    remember(own) {
      const current = getForeground() as number | bigint
      if (current && BigInt(current) !== own.readBigInt64LE()) previous = current
    },
    restore() {
      if (previous && isWindow(previous)) setForeground(previous)
      previous = 0
    }
  }
}

const nothing: Foreground = { remember: () => undefined, restore: () => undefined }

export function createForeground(): Foreground {
  if (process.platform !== 'win32') return nothing
  try {
    return loadWindows()
  } catch (error) {
    console.error('Focus handling is unavailable', error)
    return nothing
  }
}
