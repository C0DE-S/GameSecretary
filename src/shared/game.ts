import type { Game } from './types'

export interface FrontWindow {
  /** Full path of the program, or empty when Windows does not tell. */
  path: string
  title: string
  /** True when the window covers a whole screen, taskbar included. */
  fullscreen: boolean
}

/** Folders where game stores put one folder per game. */
const STORE_FOLDER = /[\\/](steamapps[\\/]common|epic games|gog galaxy[\\/]games|gog games|xboxgames|riot games)[\\/]([^\\/]+)[\\/]/i

/** Programs that often fill the screen without being a game. */
const NOT_GAMES = new Set(
  (
    'explorer searchhost startmenuexperiencehost shellexperiencehost lockapp applicationframehost textinputhost ' +
    'chrome msedge firefox brave opera vivaldi iexplore vlc mpc-hc64 mpc-be64 wmplayer powerpnt obs64 discord ' +
    'steam steamwebhelper epicgameslauncher code devenv mstsc vmconnect zoom teams ms-teams launcher'
  ).split(' ')
)

const clean = (name: string): string => name.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim()

/** Decides whether the window in front is a game, and how to recognize that game next time. */
export function identifyGame({ path, title, fullscreen }: FrontWindow): Game | null {
  const program = (path.split(/[\\/]/).at(-1) ?? '').replace(/\.exe$/i, '')
  if (NOT_GAMES.has(program.toLowerCase())) return null
  const store = STORE_FOLDER.exec(path)
  if (store) {
    // The folder stays the same when the game is moved to another drive or starts through another program.
    if (/^(launcher|directxredist|steamworks shared|wallpaper_engine)$/i.test(store[2])) return null
    return { key: `store:${store[2].toLowerCase()}`, name: clean(store[2]) }
  }
  if (!fullscreen) return null
  const name = clean(title) || program
  if (!name) return null
  return { key: path ? `path:${path.toLowerCase()}` : `title:${name.toLowerCase()}`, name: name.slice(0, 60) }
}
