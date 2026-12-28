import { createRoot } from 'react-dom/client'
import { App } from './App'
import {
  addImage,
  countUp,
  createNote,
  followClock,
  followGame,
  noteName,
  ring,
  saveNow,
  screenshotNote,
  shownWidgets,
  startListsOver,
  startSaving,
  tidyUp,
  toast,
  toggleLastTimer,
  togglePins,
  useApp,
  withoutPinsNews
} from './store'
import { endDrags } from './drag'
import './styles.css'
import { applyTheme } from './theme'

const { getState: get, setState: set } = useApp

async function start(): Promise<void> {
  // The first mode event can arrive while the page is still starting, so listen first.
  const ready = window.gs.bootstrap()
  window.gs.onEvent((event) => {
    void ready.then(() => {
      switch (event.type) {
        case 'mode':
          if (event.mode === 'passive') {
            ;(document.activeElement as HTMLElement | null)?.blur()
            set({ mode: 'passive', pinsVisible: event.pinsVisible, panel: null, shot: null, toasts: [], previewing: '' })
            window.gs.discardShot()
            endDrags()
            void saveNow()
          } else set({ mode: 'active', pinsVisible: event.pinsVisible, toasts: withoutPinsNews(), played: { ms: event.playedMs, at: Date.now() } })
          startListsOver()
          // Two frames: one to draw, one to be sure it reached the screen.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => window.gs.modeRendered(event.token, shownWidgets(get().data).some((w) => w.pinned)))
          )
          break
        case 'shot':
          set({ shot: event.shot, panel: null })
          break
        case 'image': {
          const id = addImage(event.image, screenshotNote(get()))
          const note = get().data.notes.find((n) => n.id === id)!
          const name = noteName(note)
          toast('imageAdded', { values: { name } })
          break
        }
        case 'game':
          followGame(event.game)
          break
        case 'togglePins':
          void togglePins()
          break
        case 'counterUp':
          countUp()
          break
        case 'timer':
          toggleLastTimer()
          break
        case 'ring':
          ring(event.id)
          break
        case 'newNote':
          set({ shot: null })
          window.gs.discardShot()
          createNote()
          break
        case 'error':
          toast(event.code === 'capture' ? 'errorCapture' : 'errorSave', { error: true })
          break
        case 'webEscape':
          // The next press closes the overlay, as with any other field.
          if (document.activeElement?.tagName === 'WEBVIEW') (document.activeElement as HTMLElement).blur()
          else window.gs.setMode('passive')
          break
        case 'webDownload':
          toast('webDownload', { error: true })
          break
        case 'flush':
          ;(document.activeElement as HTMLElement | null)?.blur()
          void saveNow().finally(() => window.gs.flushed())
          break
      }
    })
  })

  const { state, failedHotkeys, recovered, restored } = await ready
  const lastNote = shownWidgets(state).findLast((w) => w.kind === 'note')
  set({ data: state, failedHotkeys, currentNoteId: lastNote?.refId ?? '' })
  applyTheme(state.settings)
  useApp.subscribe((s, before) => {
    if (s.data.settings !== before.data.settings) applyTheme(s.data.settings)
  })
  startSaving()
  tidyUp()
  startListsOver()
  // For a list that stays on screen past its time.
  setInterval(startListsOver, 30_000)
  setInterval(followClock, 1000)
  createRoot(document.getElementById('root')!).render(<App />)
  if (restored) toast('dataReplaced')
  if (recovered) toast('recovered', { error: true })
  if (failedHotkeys.length) {
    toast('hotkeysFailed', { error: true, action: { key: 'openSettings', run: () => set({ panel: 'settings' }) } })
  }
}

void start()
