/**
 * A small expression evaluator for the calculator. It never runs input as code.
 *
 * Percent follows pocket calculators: "200 + 10%" is 220 and "200 * 10%" is 20.
 */
const FUNCTIONS: Record<string, (n: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round
}

type Value = { n: number; percent: boolean }

export function evaluate(input: string, ans = 0): number {
  const src = input
    .normalize('NFKC')
    .replace(/[×✕]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−ー–]/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi')
    .replace(/,/g, '')
    .toLowerCase()
  const tokens = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z]+|[-+*/^()%]|\S/g) ?? []
  let i = 0
  const fail = (): never => {
    throw new SyntaxError('Invalid expression')
  }
  const plain = (v: Value): number => (v.percent ? v.n / 100 : v.n)

  function primary(): number {
    const token = tokens[i++]
    if (token === undefined) return fail()
    if (/^[\d.]/.test(token)) {
      const n = Number(token)
      return Number.isNaN(n) ? fail() : n
    }
    if (token === '(') {
      const n = sum()
      if (i < tokens.length && tokens[i++] !== ')') return fail()
      return n
    }
    if (token === 'pi') return Math.PI
    if (token === 'ans') return ans
    const fn = Object.hasOwn(FUNCTIONS, token) ? FUNCTIONS[token] : undefined
    return fn ? fn(primary()) : fail()
  }

  function power(): Value {
    let n = primary()
    let percent = false
    while (tokens[i] === '%') {
      if (percent) n /= 100
      percent = true
      i++
    }
    if (tokens[i] === '^') {
      i++
      return { n: plain({ n, percent }) ** plain(unary()), percent: false }
    }
    return { n, percent }
  }

  function unary(): Value {
    if (tokens[i] === '-') {
      i++
      const v = unary()
      return { n: -v.n, percent: v.percent }
    }
    if (tokens[i] === '+') {
      i++
      return unary()
    }
    return power()
  }

  function product(): Value {
    let left = unary()
    for (;;) {
      const token = tokens[i]
      if (token === '*' || token === '/') {
        i++
        const right = plain(unary())
        left = { n: token === '*' ? plain(left) * right : plain(left) / right, percent: false }
      } else if (token === '(' || (token !== undefined && /^[a-z]/.test(token))) {
        // Implicit multiplication: 2(3 + 4), 2pi
        left = { n: plain(left) * plain(unary()), percent: false }
      } else return left
    }
  }

  function sum(): number {
    let left = plain(product())
    while (tokens[i] === '+' || tokens[i] === '-') {
      const sign = tokens[i++] === '+' ? 1 : -1
      const right = product()
      left += sign * (right.percent ? (left * right.n) / 100 : right.n)
    }
    return left
  }

  const result = sum()
  if (i < tokens.length || !Number.isFinite(result)) return fail()
  return result
}

/** Hides binary rounding noise such as 0.1 + 0.2 = 0.30000000000000004. */
export function formatNumber(n: number, group = true): string {
  const digits = Math.floor(Math.log10(Math.abs(n) || 1)) + 1
  const rounded = Number.isSafeInteger(n) ? n : Number(n.toPrecision(Math.min(15, Math.max(12, digits + 2))))
  if (rounded === 0) return '0'
  if ((Math.abs(rounded) >= 1e15 && !Number.isSafeInteger(rounded)) || Math.abs(rounded) < 1e-9) return rounded.toExponential()
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 20, useGrouping: group })
}
