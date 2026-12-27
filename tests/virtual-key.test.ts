import { expect, it } from 'vitest'
import { virtualKey } from '../src/main/virtual-key'

it.each([
  ['Control+Alt+G', 0x47],
  ['F8', 0x77],
  ['Control+Alt+num1', 0x61],
  ['Alt+`', 0xc0],
  ['Control+Shift+7', 0x37],
  ['Control+Alt+Left', 0x25],
  ['', 0]
])('%s ends in key %i', (keys, code) => expect(virtualKey(keys)).toBe(code))
