/** The keys of a US keyboard in the numbers Windows gives them, the way Electron reads a shortcut. */
const NAMED: Record<string, number> = {
  Tab: 0x09, Space: 0x20, PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24, Left: 0x25, Up: 0x26, Right: 0x27, Down: 0x28,
  Insert: 0x2d, Delete: 0x2e, ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0,
  '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde
}

/** The number of the last key of a shortcut such as `Control+Alt+G`, or 0 when it is unknown. */
export function virtualKey(accelerator: string): number {
  const key = accelerator.split('+').at(-1) ?? ''
  if (/^[A-Z0-9]$/.test(key)) return key.charCodeAt(0)
  const [, kind, number] = /^(F|num)(\d+)$/.exec(key) ?? []
  if (kind) return (kind === 'F' ? 0x6f : 0x60) + Number(number)
  return NAMED[key] ?? 0
}
