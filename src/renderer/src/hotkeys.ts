/** Turns a key press into the text Electron uses to name hotkeys, or null while it is incomplete. */
export function acceleratorFrom(e: {
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}): string | null {
  const key = keyName(e.code)
  if (!key) return null
  const modifiers = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean)
  // A bare letter as a hotkey would swallow normal typing in every app. Shift alone still types.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !/^F\d+$/.test(key)) return null
  return [...modifiers, key].join('+')
}

/**
 * Keys that Windows or nearly every program uses. A shortcut works everywhere, so taking Ctrl+C would
 * stop copying in all of them.
 */
export function isReserved(accelerator: string): boolean {
  return (
    /^Control\+([A-Z0-9]|num\d|Tab|Home|End|PageUp|PageDown|Insert|Delete|Left|Right|Up|Down|[-=])$/.test(accelerator) ||
    /^(Control\+)?Alt\+(Shift\+)?(Tab|F4|Space|Delete)$/.test(accelerator) ||
    /^Alt\+(Left|Right)$/.test(accelerator) ||
    /^Control\+(Shift\+Tab|F4)$/.test(accelerator) ||
    /(^|\+)Super\+/.test(accelerator)
  )
}

const NAMED: Record<string, string> = {
  Space: 'Space', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left',
  ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete'
}

function keyName(code: string): string | null {
  const simple = /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1\d|2[0-4])))$/.exec(code)
  if (simple) return simple[1] ?? simple[2] ?? simple[3]
  const pad = /^Numpad(\d)$/.exec(code)
  return pad ? `num${pad[1]}` : (NAMED[code] ?? null)
}

export const hotkeyLabel = (accelerator: string): string => accelerator.replace('Control', 'Ctrl').split('+').join(' + ')
