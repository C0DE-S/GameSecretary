import { session, type Session, type WebContents } from 'electron'
import { isWebUrl } from '../shared/web'
import { WEB_PARTITION } from '../shared/types'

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
    page.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') events.onEscape()
    })
  })
  return web
}
