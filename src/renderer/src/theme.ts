import { FONT_STYLES, type FontStyle, type Settings } from '../../shared/types'

/** Every theme the app offers. The names match the themes compiled in styles.css. */
export const DARK_THEMES = [
  'secretary-dark', 'dark', 'night', 'dim', 'dracula', 'business', 'forest', 'coffee', 'sunset', 'black', 'abyss',
  'halloween', 'synthwave', 'luxury', 'aqua'
]
export const LIGHT_THEMES = [
  'secretary-light', 'light', 'nord', 'cyberpunk', 'retro', 'caramellatte', 'autumn', 'cupcake', 'bumblebee', 'emerald',
  'corporate', 'valentine', 'garden', 'lofi', 'pastel', 'fantasy', 'wireframe', 'cmyk', 'acid', 'lemonade', 'winter', 'silk'
]
export const THEMES = [...DARK_THEMES, ...LIGHT_THEMES]

const FONTS: Record<FontStyle, string> = {
  sans: '"Segoe UI", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif',
  rounded: '"BIZ UDPGothic", "Meiryo UI", "Hiragino Maru Gothic ProN", "Yu Gothic UI", sans-serif',
  serif: '"BIZ UDPMincho", "Yu Mincho", "Hiragino Mincho ProN", serif',
  mono: '"Cascadia Mono", "BIZ UDGothic", Consolas, monospace'
}

export const isFontStyle = (font: string): font is FontStyle => FONT_STYLES.includes(font as FontStyle)

/** A font that is missing, such as on another computer, gives way to the default one. */
const fontFamily = (font: string): string => (isFontStyle(font) ? FONTS[font] : `"${font.replace(/["\\\n]/g, '')}", ${FONTS.sans}`)

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Black or white, whichever reads better on the given color. */
export const readableOn = (hex: string): string =>
  luminance([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))) > 0.179 ? '#111111' : '#ffffff'

/** Whether the text stands out from the background at all. Themes bring colors in any notation, so a canvas reads them. */
export function isReadable({ theme, overrides }: Settings): boolean {
  if (!overrides.content) return true
  const probe = Object.assign(document.createElement('div'), { hidden: true })
  probe.dataset.theme = theme
  document.body.append(probe)
  const base = overrides.base || getComputedStyle(probe).getPropertyValue('--color-base-100')
  probe.remove()
  const canvas = new OffscreenCanvas(1, 1).getContext('2d')!
  const [a, b] = [base, overrides.content].map((color) => {
    canvas.fillStyle = color
    canvas.fillRect(0, 0, 1, 1)
    return luminance([...canvas.getImageData(0, 0, 1, 1).data.subarray(0, 3)])
  })
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) > 2
}

export function themeVariables(settings: Settings): Record<string, string> {
  const { base, content, primary, radius } = settings.overrides
  const vars: Record<string, string> = {
    '--panel-opacity': `${Math.round(settings.panelOpacity * 100)}%`,
    '--app-font': fontFamily(settings.font),
    'font-size': `${14 * settings.scale}px`
  }
  if (base) {
    const text = content || readableOn(base)
    vars['--color-base-100'] = base
    vars['--color-base-200'] = `color-mix(in oklab, ${base}, ${text} 5%)`
    vars['--color-base-300'] = `color-mix(in oklab, ${base}, ${text} 16%)`
    vars['--color-base-content'] = text
  } else if (content) vars['--color-base-content'] = content
  if (primary) {
    vars['--color-primary'] = primary
    vars['--color-primary-content'] = readableOn(primary)
  }
  if (radius !== null) {
    vars['--radius-box'] = `${radius}px`
    vars['--radius-field'] = `${Math.round(radius * 0.6)}px`
    vars['--radius-selector'] = `${Math.round(radius * 0.6)}px`
  }
  return vars
}

let applied: string[] = []

export function applyTheme(settings: Settings): void {
  const root = document.documentElement
  root.dataset.theme = settings.theme
  root.lang = settings.lang
  for (const name of applied) root.style.removeProperty(name)
  const vars = themeVariables(settings)
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
  applied = Object.keys(vars)
}

const LOOK_KEYS = ['theme', 'overrides', 'font', 'scale', 'panelOpacity', 'solidText', 'dim', 'dock'] as const
export type Look = Pick<Settings, (typeof LOOK_KEYS)[number]>

export const pickLook = (s: Settings): Look =>
  Object.fromEntries(LOOK_KEYS.map((k) => [k, s[k]])) as unknown as Look
