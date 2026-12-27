import { once } from 'node:events'
import { session, webContents, type Session, type WebContents } from 'electron'
import { isWebUrl } from '../shared/web'
import { WEB_PARTITION } from '../shared/types'

const ANSWER_MS = 1500
/** Nobody waits for a page out of sight, so one that is only busy gets the time to finish. */
const HIDDEN_ANSWER_MS = 10_000
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const pagesOf = (host: WebContents): WebContents[] =>
  webContents.getAllWebContents().filter((page) => page.getType() === 'webview' && page.hostWebContents === host && !page.isCrashed())

let lastWish = 0

/**
 * Stops the scripts of the pages while nobody can see them, so that they cost the game nothing. To
 * Chromium a page inside another one always counts as visible, so it is held the way a debugger does.
 */
export async function restPages(host: WebContents, rest: boolean): Promise<void> {
  const wish = ++lastWish
  if (rest) await endStuckPages(host, HIDDEN_ANSWER_MS, () => wish === lastWish)
  if (wish !== lastWish) return
  for (const page of pagesOf(host)) {
    try {
      if (!rest) {
        // Lets the scripts go on, too.
        if (page.debugger.isAttached()) page.debugger.detach()
        continue
      }
      void page.mainFrame.executeJavaScript(`document.querySelectorAll('video, audio').forEach((m) => m.pause())`).catch(() => undefined)
      if (!page.debugger.isAttached()) page.debugger.attach()
      await page.debugger.sendCommand('Debugger.enable')
      if (wish === lastWish) await page.debugger.sendCommand('Debugger.pause')
    } catch (error) {
      console.error('The page goes on in the background', error)
    }
  }
}

/** Ends a page that has stopped answering, since it could not be left otherwise. */
export async function endStuckPages(host: WebContents, patience = ANSWER_MS, wanted = (): boolean => true): Promise<void> {
  for (const page of pagesOf(host)) {
    const answered = page.mainFrame.executeJavaScript('1').then(() => true, () => true)
    if (await Promise.race([answered, pause(patience).then(() => false)])) continue
    if (page.isDestroyed() || !wanted()) continue
    const gone = once(page, 'render-process-gone')
    page.forcefullyCrashRenderer()
    await Promise.race([gone, pause(ANSWER_MS)])
  }
}

/**
 * The small browser. Its pages run apart from the overlay: without access to it, to files or to
 * the computer, and with their own cookies.
 */
export function setUpBrowser(host: WebContents, events: { onEscape: () => void; onDownload: () => void }): Session {
  const web = session.fromPartition(WEB_PARTITION)
  // Otherwise Chromium downloads dictionaries from the internet.
  web.setSpellCheckerLanguages([])
  web.setSpellCheckerEnabled(false)
  // Sites turn unknown browsers away, so name only the engine.
  web.setUserAgent(web.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w-]+\/[\w.-]+/g, ''))
  web.setPermissionRequestHandler((_contents, permission, done) => done(permission === 'clipboard-sanitized-write'))
  web.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write')
  web.on('will-download', (event) => {
    event.preventDefault()
    events.onDownload()
  })

  host.on('will-attach-webview', (event, preferences, params) => {
    delete preferences.preload
    Object.assign(preferences, { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, disableDialogs: true, spellcheck: false })
    if (params.partition !== WEB_PARTITION || !isWebUrl(params.src)) event.preventDefault()
  })
  host.on('did-attach-webview', (_event, page) => {
    // Links that ask for a new window open in the same one.
    page.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) void page.loadURL(url).catch(() => undefined)
      return { action: 'deny' }
    })
    page.on('will-navigate', (event) => {
      if (!isWebUrl(event.url)) event.preventDefault()
    })
    // Leaving is up to the person, not to the page.
    page.on('will-prevent-unload', (event) => event.preventDefault())
    page.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') events.onEscape()
    })
  })
  return web
}
