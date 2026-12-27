import { describe, expect, it } from 'vitest'
import { identifyGame } from '../src/shared/game'

describe('identifyGame', () => {
  const front = (path: string, title = '', fullscreen = false) => identifyGame({ path, title, fullscreen })

  it('recognizes games from store folders, on any drive and through any program', () => {
    const game = { key: 'store:elden ring', name: 'ELDEN RING' }
    expect(front('C:\\Program Files (x86)\\Steam\\steamapps\\common\\ELDEN RING\\Game\\eldenring.exe')).toEqual(game)
    expect(front('D:\\SteamLibrary\\steamapps\\common\\ELDEN RING\\Game\\start_protected_game.exe')).toEqual(game)
    expect(front('C:\\XboxGames\\Halo Infinite\\Content\\HaloInfinite.exe')?.name).toBe('Halo Infinite')
  })

  it('takes other programs only when they fill the screen', () => {
    expect(front('D:\\Games\\rpg.exe', '勇者の冒険™', true)).toEqual({ key: 'path:d:\\games\\rpg.exe', name: '勇者の冒険' })
    expect(front('D:\\Games\\rpg.exe', '勇者の冒険')).toBeNull()
    expect(front('', 'Protected Game', true)?.key).toBe('title:protected game')
  })

  it('ignores the desktop, browsers and launchers', () => {
    expect(front('C:\\Windows\\explorer.exe', 'Program Manager', true)).toBeNull()
    expect(front('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '動画', true)).toBeNull()
    expect(front('C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\x.exe', 'Epic', true)).toBeNull()
    expect(front('', '', true)).toBeNull()
  })
})
