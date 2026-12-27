import { expect, it } from 'vitest'
import { DEFAULT_HOTKEYS } from '../src/shared/state'
import { isReserved } from '../src/renderer/src/hotkeys'

it.each(['Control+C', 'Control+V', 'Alt+F4', 'Alt+Tab', 'Control+Alt+Delete', 'Super+D', 'Control+Tab'])('%s is reserved', (keys) =>
  expect(isReserved(keys)).toBe(true)
)
it.each([...Object.values(DEFAULT_HOTKEYS), 'F8', 'Control+Shift+C', 'Alt+`', 'Shift+F3', 'Control+Alt+num1'])('%s is free', (keys) =>
  expect(isReserved(keys)).toBe(false)
)
