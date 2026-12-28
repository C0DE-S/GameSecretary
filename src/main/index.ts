import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  protocol,
  screen,
  session,
  shell,
  type Display,
  type NativeImage,
  type Rectangle
} from 'electron'
import trayIcon from '../../build/icon.png?asset'
import { identifyGame } from '../shared/game'
import { dueAt } from '../shared/time'
import { IMAGE_FILE, normalizeSettings, normalizeState } from '../shared/state'
import { virtualKey } from './virtual-key'
import {
  HOTKEY_ACTIONS,
  type AppState,
  type CropRect,
  type Game,
  type HotkeyAction,
  type ImageRef,
  type Lang,
  type Mode,
  type OverlayEvent,
  type Settings
} from '../shared/types'
import { isWebUrl } from '../shared/web'
import { endStuckPages, restPages, setUpBrowser } from './browser'
import { createFrontWindow, type Rect } from './front-window'
import { Storage, wantsGpu } from './storage'

const frontWindow = createFrontWindow()
const MAX_IMAGE_BYTES = 60 * 1024 * 1024
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

app.commandLine.appendSwitch('disable-component-update')
if (process.env.GS_DATA_DIR) app.setPath('userData', process.env.GS_DATA_DIR)
const dataDir = join(app.getPath('userData'), 'data')
if (!wantsGpu(dataDir)) app.disableHardwareAcceleration()
// Otherwise the graphics card may show the overlay and a browser below it as separate layers, and the
// see-through parts flicker whenever it changes how it does that.
if (process.platform === 'win32' && !process.env.GS_DCOMP) app.commandLine.appendSwitch('disable-direct-composition')

protocol.registerSchemesAsPrivileged([{ scheme: 'gs-image', privileges: { standard: true, secure: true } }])

let win: BrowserWindow
let tray: Tray | undefined
let storage: Storage
let state: AppState
let recovered = false
/** From replacing the data until the page has taken it over. */
let restored = false
let copiedOn = ''
let failedHotkeys: HotkeyAction[] = []

let mode: Mode = 'passive'
let pinsVisible = true
let shot: { id: string; image: NativeImage; preview: Buffer } | undefined
let capturing = false
let quitting = false
/** Whether another window still has to get the keyboard back. */
let keyboardOwed = false

const send = (event: OverlayEvent): void => win.webContents.send('event', event)

// ---- Window modes -------------------------------------------------------

function targetDisplay(): Display {
  return state.settings.display === 'primary'
    ? screen.getPrimaryDisplay()
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
}

/**
 * The part of the screen to cover. While the taskbar can be seen, the overlay stays beside it like a
 * maximized window. Over a full-screen game it takes the whole screen. It never shares its place with
 * the taskbar, because Windows keeps changing which of the two is in front.
 */
function overlayArea({ bounds, workArea }: Display): Rectangle {
  const taskbar = { ...bounds }
  if (workArea.width < bounds.width) {
    taskbar.width = bounds.width - workArea.width
    if (workArea.x === bounds.x) taskbar.x += workArea.width
  } else if (workArea.height < bounds.height) {
    taskbar.height = bounds.height - workArea.height
    if (workArea.y === bounds.y) taskbar.y += workArea.height
  } else return bounds
  const { x, y, width, height } = process.platform === 'win32' ? screen.dipToScreenRect(null, taskbar) : taskbar
  // Several places, since a small window of another program may lie on the taskbar.
  const points = [0.05, 0.25, 0.5, 0.75, 0.95].map((part) => ({
    x: Math.round(x + width * (width > height ? part : 0.5)),
    y: Math.round(y + height * (width > height ? 0.5 : part))
  }))
  if (frontWindow.taskbarAt(points)) return workArea
  const cut = Number(process.env.GS_SHRINK ?? 0)
  return cut < 0 ? { ...bounds, y: bounds.y - cut, height: bounds.height + cut } : { ...bounds, height: bounds.height - cut }
}

const sameArea = (a: Rectangle, b: Rectangle): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

const handle = (): bigint => win.getNativeWindowHandle().readBigInt64LE()

function raise(): void {
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setSkipTaskbar(true)
}

/** With `forward`, the page still learns where the mouse is. */
function letClicksThrough(forward: boolean): void {
  win.setIgnoreMouseEvents(true, { forward })
  // Windows shows nothing of such a window without an opacity when the graphics card draws it.
  // Without the card it is the other way around.
  if (process.platform === 'win32' && app.getGPUFeatureStatus().gpu_compositing.startsWith('enabled')) win.setOpacity(1)
}

let renderToken = 0
let onRendered: ((hasPins: boolean) => void) | undefined

/** Switches the page and waits until it has painted, so no stale frame is shown. */
function renderMode(next: Mode): Promise<boolean> {
  mode = next
  const token = ++renderToken
  // Whoever still waits for an earlier switch need not.
  onRendered?.(false)
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(state.widgets.some((w) => w.pinned)), 200)
    const finish = (hasPins: boolean): void => {
      clearTimeout(timer)
      resolve(hasPins)
    }
    onRendered = finish
    send({ type: 'mode', mode: next, pinsVisible, token, playedMs: game ? (played.get(game.key)?.ms ?? 0) : 0 })
  })
}

async function activate(area = mode === 'active' ? win.getBounds() : overlayArea(targetDisplay())): Promise<void> {
  frontWindow.remember()
  keyboardOwed = true
  followGame()
  const rendered = renderMode('active')
  win.setIgnoreMouseEvents(false)
  win.setFocusable(true)
  win.setBounds(area)
  raise()
  win.show()
  win.focus()
  await rendered
}

/** `giveBack` returns the keyboard to the window that had it before. */
async function deactivate(giveBack = true): Promise<void> {
  if (!giveBack) keyboardOwed = false
  const token = renderToken + 1
  const hasPins = await renderMode('passive')
  if (token !== renderToken || win.isDestroyed()) return
  // Hand the keyboard back while this window still has it: only then does Windows allow it.
  if (keyboardOwed) frontWindow.restore()
  keyboardOwed = false
  win.hide()
  win.setFocusable(false)
  void freeKeyboard()
  if (!hasPins || !pinsVisible) return
  letClicksThrough(state.settings.clickablePins)
  raise()
  win.showInactive()
}

/** A click at the last moment can bring the closing overlay to the front again. Then the keyboard would be stuck here. */
async function freeKeyboard(): Promise<void> {
  const token = renderToken
  for (const ms of [0, 50, 150, 300]) {
    await wait(ms)
    if (token !== renderToken || win.isDestroyed()) return
    if (frontWindow.isStuck(handle())) frontWindow.restore()
  }
}

/** Whether a window lies on the screen that the overlay is on. */
function isBehind(rect: Rect): boolean {
  const { x, y, width, height } = screen.dipToScreenRect(null, screen.getDisplayMatching(win.getBounds()).bounds)
  // By its middle, since a maximized window reaches a few pixels into the next screen.
  const [mx, my] = [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2]
  return mx >= x && mx < x + width && my >= y && my < y + height
}

/**
 * Closes the overlay when the user goes to another program below it, such as with Alt+Tab or the
 * taskbar. A program on another screen can be used along with the overlay.
 */
async function closeWhenLeft(): Promise<void> {
  // For a moment no window has the keyboard while Windows switches.
  for (const ms of [50, 150, 300]) {
    await wait(ms)
    if (mode !== 'active' || capturing || win.isFocused()) return
    const other = frontWindow.otherApp()
    if (!other) continue
    if (!isBehind(other)) return
    frontWindow.remember()
    return deactivate(false)
  }
}

/** Follows a new screen size, and keeps pinned windows clear of a taskbar that appeared. */
function fitArea(): void {
  if (!win.isVisible()) return
  const area = overlayArea(screen.getDisplayMatching(win.getBounds()))
  if (!sameArea(area, win.getBounds())) win.setBounds(area)
}

// ---- Following the game ---------------------------------------------------

const GAME_CHECK_MS = 1000
let game: Game | undefined
let gameInFront = false
/** How long each game has been played without a longer break. */
const played = new Map<string, { ms: number; at: number }>()
const BREAK_MS = 30 * 60 * 1000

/** Tells the page when another game comes to the front. Returns true if it did. */
function followGame(): boolean {
  if (!state.settings.followGame) return false
  const front = frontWindow.changed()
  if (!front) return false
  const { rect } = front
  const fullscreen = screen.getAllDisplays().some((display) => {
    const d = process.platform === 'win32' ? screen.dipToScreenRect(null, display.bounds) : display.bounds
    return rect.left <= d.x && rect.top <= d.y && rect.right >= d.x + d.width && rect.bottom >= d.y + d.height
  })
  const next = identifyGame({ ...front, fullscreen })
  gameInFront = next !== null
  if (!next || next.key === game?.key) return false
  game = next
  send({ type: 'game', game })
  return true
}

function countPlayTime(): void {
  if (!game || !gameInFront) return
  const now = Date.now()
  const last = played.get(game.key)
  const since = last ? now - last.at : Infinity
  // A longer step means that the computer slept or another program was used.
  const ms = since > BREAK_MS ? 0 : last!.ms + (since < 5 * GAME_CHECK_MS ? since : 0)
  played.set(game.key, { ms, at: now })
}

function watchGame(): void {
  setInterval(() => {
    if (win.isDestroyed()) return
    countPlayTime()
    // The pinned items of the new game may differ, so show the closed overlay again.
    if (mode !== 'passive' || capturing) return
    fitArea()
    if (frontWindow.isStuck(handle())) frontWindow.restore()
    // Some games are always on top as well, and rise above the overlay when they are clicked.
    if (win.isVisible() && frontWindow.isAbove(handle())) win.moveTop()
    if (followGame()) void deactivate()
  }, GAME_CHECK_MS)
}

const setMode = (next: Mode): Promise<void> => (next === 'active' ? activate() : deactivate())

// ---- Screenshots --------------------------------------------------------

/** Makes the page invisible or visible again. The window stays as it is, and so does the keyboard. */
async function showPage(visible: boolean): Promise<void> {
  const change = win.webContents.executeJavaScript(`
    document.documentElement.style.opacity = '${visible ? '' : '0'}'
    new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))`)
  await Promise.race([change.catch(console.error), wait(500)])
}

async function grabScreen(display: Display): Promise<NativeImage> {
  const visible = win.isVisible()
  if (visible) {
    await showPage(false)
    // Until the monitor shows it as well.
    await wait(80)
  }
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.bounds.width * display.scaleFactor),
        height: Math.round(display.bounds.height * display.scaleFactor)
      }
    })
    const source =
      sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined)
    if (!source || source.thumbnail.isEmpty()) throw new Error('No screen image')
    return source.thumbnail
  } finally {
    if (visible) await showPage(true)
  }
}

async function capture(kind: 'region' | 'instant'): Promise<void> {
  // While an area is being chosen, a second picture would replace the one on screen.
  if (capturing || shot) return
  capturing = true
  try {
    const display =
      mode === 'active' ? screen.getDisplayMatching(win.getBounds()) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const area = mode === 'active' ? win.getBounds() : overlayArea(display)
    const image = await grabScreen(display)
    if (kind === 'instant') {
      send({ type: 'image', image: await storeImage(image) })
      if (mode === 'passive') void showBriefly()
      return
    }
    // Only what the overlay will cover, so that the picture lies exactly over the real screen.
    const { width, height } = image.getSize()
    const [sx, sy] = [width / display.bounds.width, height / display.bounds.height]
    const part = image.crop({
      x: Math.round((area.x - display.bounds.x) * sx),
      y: Math.round((area.y - display.bounds.y) * sy),
      width: Math.round(area.width * sx),
      height: Math.round(area.height * sy)
    })
    shot = { id: randomUUID(), image: part, preview: part.toJPEG(92) }
    send({ type: 'shot', shot: { id: shot.id, url: `gs-image://shot/${shot.id}`, ...part.getSize(), fromClosed: mode === 'passive' } })
    await activate(area)
  } catch (error) {
    console.error('Screenshot failed', error)
    shot = undefined
    send({ type: 'error', code: 'capture' })
  } finally {
    capturing = false
  }
}

let briefUntil = 0
/** The closed overlay that a message is being shown over. */
let briefToken = -1

/** Lets a message appear over the game, without taking the keyboard. */
async function showBriefly(ms = 2300): Promise<void> {
  const token = renderToken
  const showing = briefToken === token
  if (!showing && win.isVisible()) return
  briefUntil = Math.max(showing ? briefUntil : 0, Date.now() + ms)
  if (showing) return
  briefToken = token
  win.setBounds(overlayArea(screen.getDisplayNearestPoint(screen.getCursorScreenPoint())))
  letClicksThrough(false)
  win.setFocusable(false)
  raise()
  win.showInactive()
  while (token === renderToken && Date.now() < briefUntil) await wait(200)
  // Skip if the overlay was opened or closed in the meantime.
  if (token !== renderToken) return
  briefToken = -1
  if (mode === 'passive') void deactivate()
}

// ---- Timers ---------------------------------------------------------------

let ringing: NodeJS.Timeout | undefined
/** Set once the first screen is there. A message shown before would be hidden again right away. */
let started = false
/** When each timer rang last, as the page needs a moment to report back. */
const rang = new Map<string, number>()

/** Timers run here, because Windows slows down a page that cannot be seen. */
function scheduleRings(): void {
  clearTimeout(ringing)
  if (!started) return
  const waiting = state.timers.filter((timer) => dueAt(timer) !== rang.get(timer.id))
  const next = Math.min(...waiting.map(dueAt))
  if (next === Infinity) return
  // Asks again now and then, since the clock can change and the computer can sleep.
  ringing = setTimeout(() => {
    for (const timer of waiting.filter((x) => dueAt(x) <= Date.now())) {
      rang.set(timer.id, dueAt(timer))
      send({ type: 'ring', id: timer.id })
    }
    scheduleRings()
  }, Math.min(60_000, Math.max(0, next - Date.now())))
}

async function storeImage(image: NativeImage): Promise<ImageRef> {
  return { file: await storage.saveImage(image.toPNG()), ...image.getSize() }
}

function serveImages(): void {
  protocol.handle('gs-image', async (request) => {
    const url = new URL(request.url)
    const name = url.pathname.slice(1)
    if (url.host === 'shot' && shot?.id === name) {
      return new Response(new Uint8Array(shot.preview), { headers: { 'content-type': 'image/jpeg' } })
    }
    if (url.host === 'file' && IMAGE_FILE.test(name)) {
      try {
        const data = await readFile(join(storage.imageDir, name))
        return new Response(new Uint8Array(data), { headers: { 'content-type': 'image/png' } })
      } catch {
        // Falls through to 404.
      }
    }
    return new Response(null, { status: 404 })
  })
}

// ---- Hotkeys and tray ---------------------------------------------------

const hotkeyHandlers: Record<HotkeyAction, () => void> = {
  toggle: () => void setMode(mode === 'active' ? 'passive' : 'active'),
  captureRegion: () => void capture('region'),
  captureInstant: () => void capture('instant'),
  newNote: () => void activate().then(() => send({ type: 'newNote' })),
  togglePins: () => send({ type: 'togglePins' }),
  counterUp: () => send({ type: 'counterUp' }),
  timer: () => send({ type: 'timer' })
}

/** Holding a shortcut down sends it again and again. Only the first one counts until the key is let go. */
const heldKeys = new Set<number>()
function oncePerPress(accelerator: string, run: () => void): () => void {
  const key = virtualKey(accelerator)
  return () => {
    if (heldKeys.has(key)) return
    if (frontWindow.isKeyDown(key)) {
      heldKeys.add(key)
      const timer = setInterval(() => {
        if (frontWindow.isKeyDown(key)) return
        clearInterval(timer)
        heldKeys.delete(key)
      }, 15)
    }
    run()
  }
}

function registerHotkeys(): void {
  globalShortcut.unregisterAll()
  failedHotkeys = HOTKEY_ACTIONS.filter((action) => {
    const accelerator = state.settings.hotkeys[action]
    if (!accelerator) return false
    try {
      return !globalShortcut.register(accelerator, oncePerPress(accelerator, hotkeyHandlers[action]))
    } catch {
      return true
    }
  })
}

function updateTray(): void {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(trayIcon).resize({ width: 32, height: 32 }))
    tray.on('click', hotkeyHandlers.toggle)
  }
  const ja = state.settings.lang === 'ja'
  const hidden = ja ? '「ゲーム中も表示」を隠しています' : 'What you show in game is hidden'
  tray.setToolTip(pinsVisible ? 'GameSecretary' : `GameSecretary\n${hidden}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: ja ? 'GameSecretaryを開く' : 'Open GameSecretary', click: () => void activate() },
      {
        label: ja ? '「ゲーム中も表示」にしたものを見せる' : 'Show what is visible in game',
        type: 'checkbox',
        checked: pinsVisible,
        click: hotkeyHandlers.togglePins
      },
      { type: 'separator' },
      { label: ja ? '終了' : 'Quit', click: () => app.quit() }
    ])
  )
}

function applySettings(settings: Settings): void {
  const loginChanged = settings.openAtLogin !== state.settings.openAtLogin
  state = { ...state, settings }
  registerHotkeys()
  updateTray()
  if (loginChanged && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.openAtLogin, args: ['--hidden'] })
  }
}

/** Goes on with other data. What was there before stays among the backups. */
function replaceState(next: AppState): boolean {
  try {
    storage.keepCopy(new Date(), true)
    storage.save(next)
  } catch (error) {
    console.error('Replacing the data failed', error)
    return false
  }
  applySettings(next.settings)
  state = next
  restored = true
  // The page starts again with the new data.
  win.webContents.reload()
  return true
}

// ---- Messages from the page ---------------------------------------------

function registerIpc(): void {
  const lang = (): Lang => state.settings.lang

  let loaded = false
  ipcMain.handle('bootstrap', () => {
    // After a crash the new page knows nothing yet, so bring it to where the old one was.
    if (loaded) {
      shot = undefined
      setImmediate(() => {
        if (game) send({ type: 'game', game })
        void setMode(mode)
      })
    }
    loaded = true
    const result = { state, failedHotkeys, version: app.getVersion(), recovered, restored }
    restored = false
    return result
  })
  ipcMain.handle('save', (_e, next: unknown) => {
    // The page about to be replaced still has the old data.
    if (restored) return true
    state = normalizeState(next, lang())
    scheduleRings()
    try {
      // The first change of a day, for those who never restart the app.
      const today = new Date().toDateString()
      if (today !== copiedOn) storage.keepCopy(new Date())
      copiedOn = today
      storage.save(state)
      return true
    } catch (error) {
      console.error('Saving failed', error)
      return false
    }
  })
  ipcMain.handle('applySettings', (_e, next: unknown) => {
    applySettings(normalizeSettings(next, lang()))
    return failedHotkeys
  })
  ipcMain.on('suspendHotkeys', (_e, suspended: boolean) => {
    if (suspended) globalShortcut.unregisterAll()
    else registerHotkeys()
  })
  ipcMain.on('setMode', (_e, next: Mode) => void setMode(next === 'active' ? 'active' : 'passive'))
  ipcMain.handle('setPinsVisible', async (_e, visible: boolean) => {
    pinsVisible = visible
    updateTray()
    if (mode === 'passive') await deactivate()
  })
  ipcMain.on('modeRendered', (_e, token: number, hasPins: boolean) => {
    if (token === renderToken) onRendered?.(hasPins)
  })
  ipcMain.on('setClickThrough', (_e, through: boolean) => {
    if (mode === 'passive' && state.settings.clickablePins) win.setIgnoreMouseEvents(through, { forward: true })
  })
  ipcMain.on('showBriefly', (_e, ms: number) => {
    if (mode === 'passive') void showBriefly(Math.min(10_000, ms))
  })
  ipcMain.on('capture', () => void capture('region'))
  ipcMain.handle('cropShot', async (_e, id: string, rect: CropRect) => {
    if (shot?.id !== id) return null
    const { width, height } = shot.image.getSize()
    const x = Math.min(width - 1, Math.max(0, Math.round(rect.x * width)))
    const y = Math.min(height - 1, Math.max(0, Math.round(rect.y * height)))
    const image = shot.image.crop({
      x,
      y,
      width: Math.min(width - x, Math.max(1, Math.round(rect.w * width))),
      height: Math.min(height - y, Math.max(1, Math.round(rect.h * height)))
    })
    shot = undefined
    return storeImage(image)
  })
  ipcMain.on('discardShot', () => (shot = undefined))
  ipcMain.handle('saveImage', async (_e, data: ArrayBuffer) => {
    if (data.byteLength > MAX_IMAGE_BYTES) return null
    const image = nativeImage.createFromBuffer(Buffer.from(data))
    return image.isEmpty() ? null : storeImage(image)
  })
  ipcMain.handle('readImage', (_e, file: string) =>
    IMAGE_FILE.test(file) ? readFile(join(storage.imageDir, file)).catch(() => null) : null
  )
  ipcMain.on('restPages', (_e, rest: boolean) => void restPages(win.webContents, rest))
  ipcMain.handle('endStuckPages', () => endStuckPages(win.webContents))
  const filters = [{ name: 'GameSecretary', extensions: ['zip'] }]
  ipcMain.handle('exportData', async () => {
    const day = new Date().toLocaleDateString('sv')
    const { filePath } = await dialog.showSaveDialog(win, { defaultPath: `GameSecretary-${day}.zip`, filters })
    if (!filePath) return null
    try {
      await storage.exportTo(filePath, state)
      return true
    } catch (error) {
      console.error('Export failed', error)
      return false
    }
  })
  ipcMain.handle('importData', async () => {
    const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters })
    if (!filePaths.length) return null
    try {
      return replaceState(await storage.importFrom(filePaths[0], lang()))
    } catch (error) {
      console.error('Import failed', error)
      return false
    }
  })
  ipcMain.handle('listBackups', () => storage.backups())
  ipcMain.handle('restoreBackup', (_e, name: string) => {
    const backup = storage.readBackup(name, lang())
    return backup !== null && replaceState(backup)
  })
  ipcMain.on('openExternal', (_e, url: unknown) => {
    // The other browser would open below the overlay.
    if (isWebUrl(url)) void deactivate(false).then(() => shell.openExternal(url))
  })
  ipcMain.on('openDataFolder', () => {
    void deactivate().then(() => shell.openPath(storage.dir))
  })
  ipcMain.on('quit', () => app.quit())
  ipcMain.on('restart', () => {
    app.relaunch()
    app.quit()
  })
  ipcMain.on('flushed', () => {
    quitting = true
    app.quit()
  })
}

function createWindow(): Promise<void> {
  win = new BrowserWindow({
    ...targetDisplay().workArea,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    title: 'GameSecretary',
    icon: trayIcon,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      // The timer may ring before anything was clicked.
      autoplayPolicy: 'no-user-gesture-required',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      webviewTag: true
    }
  })
  const web = setUpBrowser(win.webContents, {
    onEscape: () => {
      send({ type: 'webEscape' })
      // After the page let go of the browser, or it would keep the keyboard.
      setTimeout(() => {
        if (mode === 'active' && !win.isDestroyed()) win.webContents.focus()
      }, 50)
    },
    onDownload: () => send({ type: 'webDownload' })
  })
  ipcMain.handle('clearWebData', async () => {
    await web.clearStorageData()
    await web.clearCache()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => win.webContents.reload())
  win.on('blur', () => void closeWhenLeft())
  win.on('close', (e) => {
    // Alt+F4 closes the overlay, not the app.
    if (quitting) return
    e.preventDefault()
    void deactivate()
  })
  const devUrl = process.env.ELECTRON_RENDERER_URL
  return devUrl && !app.isPackaged ? win.loadURL(devUrl) : win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => void activate())
  // Electron would show a message box, which stops the game and keeps the app from ending.
  process.on('uncaughtException', (error) => {
    console.error(error)
    if (quitting) app.exit()
  })
  app.on('before-quit', (e) => {
    if (quitting || !win || win.isDestroyed()) return
    // Let the page hand over unsaved changes first.
    e.preventDefault()
    send({ type: 'flush' })
    setTimeout(() => {
      quitting = true
      app.quit()
    }, 1500)
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())

  void app.whenReady().then(async () => {
    app.setAppUserModelId('io.github.c0de-s.gamesecretary')
    Menu.setApplicationMenu(null)
    const lang = app.getLocale().startsWith('ja') ? 'ja' : 'en'
    try {
      storage = new Storage(dataDir)
    } catch (error) {
      const text = lang === 'ja' ? 'データの保存場所を作れないため、起動できません。' : 'The folder for your data cannot be created.'
      dialog.showErrorBox('GameSecretary', `${text}\n\n${dataDir}\n${String(error)}`)
      app.exit(1)
      return
    }
    const loaded = storage.load(lang)
    state = loaded.state
    recovered = loaded.recovered
    if (!recovered) {
      try {
        storage.keepCopy(new Date())
      } catch (error) {
        console.error('Backup failed', error)
      }
      void storage.removeUnusedImages(state).catch(console.error)
    }
    // Otherwise Chromium downloads dictionaries from the internet.
    session.defaultSession.setSpellCheckerLanguages([])
    session.defaultSession.setSpellCheckerEnabled(false)
    serveImages()
    registerIpc()
    registerHotkeys()
    updateTray()
    await createWindow()
    screen.on('display-metrics-changed', fitArea)
    watchGame()
    await setMode(process.argv.includes('--hidden') ? 'passive' : 'active')
    // Last, as a timer that ran out in the meantime shows its message now.
    started = true
    scheduleRings()
  }).catch((error: unknown) => {
    dialog.showErrorBox('GameSecretary', String(error))
    app.exit(1)
  })
}
