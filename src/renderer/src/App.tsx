import {
  BookOpen,
  Calculator as CalcIcon,
  Camera,
  ChevronsUpDown,
  EyeOff,
  Gamepad2,
  Globe,
  GripVertical,
  ListTodo,
  Settings,
  StickyNote,
  Tally5,
  Timer as TimerIcon,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { CaptureLayer } from './components/CaptureLayer'
import { NotebookPanel } from './components/NotebookPanel'
import { SettingsPanel } from './components/SettingsPanel'
import { WidgetFrame } from './components/WidgetFrame'
import { formatDuration } from '../../shared/time'
import { SIDES, type MenuItem, type Side } from '../../shared/types'
import { trackDrag } from './drag'
import { hotkeyLabel } from './hotkeys'
import { useT } from './i18n'
import {
  createNote,
  currentNotebook,
  dismissToast,
  openTodo,
  openWidget,
  setPinsVisible,
  shownWidgets,
  updateSettings,
  useApp,
  type Panel
} from './store'

/** The menu at the edge, and what belongs to it further inside. */
const DOCK_LAYOUT: Record<Side, string> = {
  bottom: 'inset-x-0 bottom-0 flex-col',
  top: 'inset-x-0 top-0 flex-col-reverse',
  left: 'inset-y-0 left-0 flex-row-reverse',
  right: 'inset-y-0 right-0 flex-row'
}

function useViewport(): [number, number] {
  const [size, setSize] = useState<[number, number]>([innerWidth, innerHeight])
  useEffect(() => {
    const update = (): void => setSize([innerWidth, innerHeight])
    addEventListener('resize', update)
    return () => removeEventListener('resize', update)
  }, [])
  return size
}

/** While the game is in front, lets clicks land only on pinned windows. */
function useClickablePins(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    let through = true
    const change = (next: boolean): void => {
      if (next === through) return
      through = next
      window.gs.setClickThrough(next)
    }
    const onMove = (e: MouseEvent): void => {
      if (e.buttons) return
      change(!document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-widget]'))
    }
    const onLeave = (): void => change(true)
    addEventListener('mousemove', onMove)
    // Inside a web page only the way in and out is reported.
    addEventListener('mouseover', onMove)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      removeEventListener('mousemove', onMove)
      removeEventListener('mouseover', onMove)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [enabled])
}

export function App(): ReactNode {
  const active = useApp((s) => s.mode === 'active')
  const pinsVisible = useApp((s) => s.pinsVisible)
  const data = useApp((s) => s.data)
  const previewing = useApp((s) => s.previewing)
  const { settings } = data
  const widgets = shownWidgets(data)
  const panel = useApp((s) => s.panel)
  const shot = useApp((s) => s.shot)
  const viewport = useViewport()
  useClickablePins(!active && settings.clickablePins)

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.isComposing) return
      const focused = document.activeElement
      if (useApp.getState().panel) useApp.setState({ panel: null })
      else if (focused instanceof HTMLElement && focused.matches('input, textarea, select')) focused.blur()
      else window.gs.setMode('passive')
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [active])

  const inGame = pinsVisible ? widgets.filter((w) => w.pinned) : []
  const shown = active ? widgets : inGame
  // The browser stays where it was while the overlay is closed, instead of loading its page again.
  const [browsed, setBrowsed] = useState(false)
  if (active && !browsed && widgets.some((w) => w.kind === 'web')) setBrowsed(true)
  const kept = browsed ? widgets.filter((w) => w.kind === 'web' && !shown.includes(w)) : []
  const upright = settings.dock === 'left' || settings.dock === 'right'

  return (
    <div className="relative h-full" data-mode={active ? 'active' : 'passive'}>
      {active && <div className="absolute inset-0" style={{ background: `rgb(0 0 0 / ${previewing ? 0 : settings.dim})` }} data-backdrop />}
      {/* Keep the order of the elements fixed: moving one would drop its focus and scroll position. */}
      {[...shown, ...kept]
        .toSorted((a, b) => a.id.localeCompare(b.id))
        .map((w) => (
          <WidgetFrame key={w.id} widget={w} z={widgets.indexOf(w) + 1} viewport={viewport} front={w === widgets.at(-1)} hidden={kept.includes(w)} />
        ))}
      {active && (
        <div
          className={`pointer-events-none absolute flex max-h-full max-w-full items-center justify-end gap-3 p-4 *:pointer-events-auto ${DOCK_LAYOUT[settings.dock]}`}
          style={{ zIndex: 4000 }}
        >
          {!upright && <Toasts />}
          {!settings.welcomed && <Welcome />}
          {panel === 'notebooks' && <NotebookPanel />}
          {panel === 'settings' && <SettingsPanel />}
          <Dock />
        </div>
      )}
      {(!active || upright) && (
        <div
          className={`pointer-events-none absolute inset-x-0 flex justify-center *:pointer-events-auto ${active ? 'bottom-4' : 'top-4'}`}
          style={{ zIndex: 4000 }}
        >
          <Toasts />
        </div>
      )}
      {active && shot && <CaptureLayer shot={shot} />}
    </div>
  )
}

function DockButton({ icon: Icon, text, label, pressed, onClick }: {
  icon: LucideIcon
  text: string
  label?: string
  pressed?: boolean
  onClick: () => void
}): ReactNode {
  return (
    <button type="button" className="icon-btn h-12! w-auto! min-w-14 gap-0.5 px-1.5 text-xs" title={label ?? text} aria-pressed={pressed} onClick={onClick}>
      <Icon size="1.55em" strokeWidth={1.8} />
      {text}
    </button>
  )
}

/** Follows the pointer to the nearest side of the screen. */
function moveDock(e: PointerEvent): void {
  if (e.button !== 0) return
  e.preventDefault()
  trackDrag(e, (_dx, _dy, { clientX, clientY }) => {
    const x = clientX / innerWidth
    const y = clientY / innerHeight
    const distance: Record<Side, number> = { bottom: 1 - y, top: y, left: x, right: 1 - x }
    const nearest = SIDES.reduce((a, b) => (distance[b] < distance[a] ? b : a))
    if (nearest !== useApp.getState().data.settings.dock) updateSettings({ dock: nearest })
  })
}

function Dock(): ReactNode {
  const t = useT()
  const panel = useApp((s) => s.panel)
  const side = useApp((s) => s.data.settings.dock)
  const upright = side === 'left' || side === 'right'
  const hotkeys = useApp((s) => s.data.settings.hotkeys)
  const notebook = useApp(currentNotebook)
  const playing = useApp((s) => s.game !== null)
  const togglePanel = (name: Panel): void => useApp.setState({ panel: panel === name ? null : name })
  const hidden = useApp((s) => s.data.settings.hiddenItems)
  const shows = (item: MenuItem): boolean => !hidden.includes(item)
  const withKey = (label: string, key: string): string => (key ? `${label} (${hotkeyLabel(key)})` : label)
  const name = notebook ? notebook.name.trim() || t('untitledNotebook') : t('shared')
  return (
    <nav className={`panel flex flex-none gap-1 p-1.5 ${upright ? 'max-h-full w-24 flex-col overflow-y-auto' : 'max-w-full flex-wrap items-center justify-center'}`} data-dock={side}>
      <span
        className={`grid cursor-move place-items-center text-base-content/50 ${upright ? 'h-4' : 'h-12 w-4'}`}
        title={t('dockMove')}
        data-dock-grip
        onPointerDown={moveDock}
      >
        <GripVertical size="1.1em" className={upright ? 'rotate-90' : ''} />
      </span>
      <button
        type="button"
        className={`icon-btn w-auto! gap-2 ${upright ? 'h-auto! gap-1 py-1.5 text-center' : 'h-12! max-w-56 grid-cols-[auto_1fr_auto] px-3 text-left'}`}
        title={`${t('notebook')}: ${name}`}
        aria-label={`${t('notebook')}: ${name}`}
        aria-pressed={panel === 'notebooks'}
        onClick={() => togglePanel('notebooks')}
      >
        <BookOpen size="1.4em" strokeWidth={1.8} />
        <span className="min-w-0 max-w-full">
          <span className="block text-xs">{t('notebook')}</span>
          <span className="block truncate font-semibold">{name}</span>
        </span>
        {!upright && <ChevronsUpDown size="1em" className="opacity-60" />}
      </button>
      <span className={`flex-none bg-base-300 ${upright ? 'mx-2 my-1 h-px' : 'mx-1 h-8 w-px'}`} />
      {shows('note') && <DockButton icon={StickyNote} text={t('dockNote')} label={withKey(t('newNote'), hotkeys.newNote)} onClick={() => createNote()} />}
      {shows('todo') && <DockButton icon={ListTodo} text={t('todo')} onClick={openTodo} />}
      {shows('calc') && <DockButton icon={CalcIcon} text={t('calc')} onClick={() => openWidget('calc')} />}
      {shows('timer') && <DockButton icon={TimerIcon} text={t('timer')} onClick={() => openWidget('timer')} />}
      {shows('counter') && <DockButton icon={Tally5} text={t('counter')} onClick={() => openWidget('counter')} />}
      {shows('web') && <DockButton icon={Globe} text={t('web')} onClick={() => openWidget('web')} />}
      {shows('capture') && <DockButton icon={Camera} text={t('dockCapture')} label={withKey(t('capture'), hotkeys.captureRegion)} onClick={() => window.gs.capture()} />}
      <DockButton icon={Settings} text={t('settings')} pressed={panel === 'settings'} onClick={() => togglePanel('settings')} />
      {shows('clock') && <Clock />}
      <button
        type="button"
        className={`btn btn-primary flex-none ${upright ? 'mt-1 h-auto min-h-12 flex-col gap-0.5 px-1 py-1.5 text-xs [word-break:auto-phrase]' : 'ml-1 h-12'}`}
        title={withKey(t(playing ? 'backToGame' : 'close'), hotkeys.toggle)}
        onClick={() => window.gs.setMode('passive')}
      >
        {playing && <Gamepad2 size="1.2em" />}
        {t(playing ? 'backToGame' : 'close')}
      </button>
    </nav>
  )
}

function Clock(): ReactNode {
  const t = useT()
  const lang = useApp((s) => s.data.settings.lang)
  const playing = useApp((s) => s.game !== null)
  const { ms, at } = useApp((s) => s.played)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  // Shifted by one unit, to show hours and minutes instead of minutes and seconds.
  const time = formatDuration((ms + Math.max(0, now - at)) / 60)
  return (
    <div className="px-2 text-center leading-tight whitespace-nowrap tabular-nums">
      <div className="font-semibold">{new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' }).format(now)}</div>
      {playing && (
        <div className="text-xs text-base-content/70" title={t('playTimeHint')}>
          {t('playTime', { time })}
        </div>
      )}
    </div>
  )
}

function Welcome(): ReactNode {
  const t = useT()
  const hotkeys = useApp((s) => s.data.settings.hotkeys)
  return (
    <section className="panel min-h-0 w-[30rem] max-w-[94vw] min-w-0 space-y-3 overflow-y-auto p-5" style={{ '--panel-opacity': '100%' } as React.CSSProperties}>
      <h1 className="text-xl font-semibold">{t('welcomeTitle')}</h1>
      <p>{t('welcomeBody')}</p>
      <p>{t('welcomePin')}</p>
      <p>{t('welcomeScreen')}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
        {(['toggle', 'captureRegion', 'captureInstant', 'newNote'] as const).map((action) => (
          <div key={action} className="contents">
            <dt>{t(`hk_${action}`)}</dt>
            <dd className="font-semibold">{hotkeyLabel(hotkeys[action]) || t('hkNone')}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => updateSettings({ welcomed: true })}>
        {t('welcomeStart')}
      </button>
    </section>
  )
}

function Toasts(): ReactNode {
  const t = useT()
  const toasts = useApp((s) => s.toasts)
  const pinsHidden = useApp((s) => s.mode === 'active' && !s.pinsVisible && shownWidgets(s.data).some((w) => w.pinned))
  return (
    <div className="flex flex-none flex-col items-center gap-2" role="status">
      {pinsHidden && (
        <div className="panel flex max-w-[34rem] items-center gap-3 border-warning! px-4 py-2" style={{ '--panel-opacity': '100%' } as React.CSSProperties}>
          <EyeOff size="1.3em" className="flex-none text-warning" />
          <span>{t('pinsHidden')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void setPinsVisible(true)}>
            {t('pinsShow')}
          </button>
        </div>
      )}
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`panel flex max-w-[34rem] items-center gap-3 px-4 py-2 ${toast.error ? 'border-error!' : ''}`}
          style={{ '--panel-opacity': '100%' } as React.CSSProperties}
        >
          <span>{t(toast.key, toast.values)}</span>
          {toast.action && (
            <button
              type="button"
              className="btn btn-ghost btn-sm text-primary"
              onClick={() => {
                toast.action!.run()
                dismissToast(toast.id)
              }}
            >
              {t(toast.action.key)}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
