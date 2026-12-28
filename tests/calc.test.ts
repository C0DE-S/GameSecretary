import { describe, expect, it } from 'vitest'
import { evaluate, formatNumber } from '../src/shared/calc'

describe('evaluate', () => {
  it.each([
    ['1+2*3', 7],
    ['(1+2)*3', 9],
    ['-2^2', -4],
    ['2^-1', 0.5],
    ['2^3^2', 512],
    ['200+10%', 220],
    ['200-10%', 180],
    ['200*10%', 20],
    ['50%', 0.5],
    ['100+50%*2', 101],
    ['sqrt(9)+1', 4],
    ['√16', 4],
    ['2(3+4)', 14],
    ['１２×３', 36],
    ['1,000÷4', 250],
    ['(1+2', 3],
    ['ans+1', 43],
    ['1.5e3', 1500]
  ])('%s = %d', (input, expected) => expect(evaluate(input, 42)).toBeCloseTo(expected, 10))

  it.each(['', '1+', '1/0', '1..2', '2 3', 'alert(1)', 'constructor', '1)', '*2'])('rejects %j', (input) =>
    expect(() => evaluate(input)).toThrow()
  )
})

describe('formatNumber', () => {
  it.each([
    [0.1 + 0.2, '0.3'],
    [1234567.5, '1,234,567.5'],
    [-0, '0'],
    [1e21, '1e+21'],
    [1234567890124, '1,234,567,890,124'],
    [1234567890123.5, '1,234,567,890,123.5'],
    [9007199254740991, '9,007,199,254,740,991'],
    [1 / 3, '0.333333333333']
  ])('%d', (n, expected) => expect(formatNumber(n)).toBe(expected))
})
