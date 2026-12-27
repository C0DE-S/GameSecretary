import {
  BookOpen,
  Calculator as CalcIcon,
  Camera,
  ChevronsUpDown,
  Gamepad2,
  ListTodo,
  Settings,
  StickyNote,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { CaptureLayer } from './components/CaptureLayer'
import { NotebookPanel } from './components/NotebookPanel'
import { SettingsPanel } from './components/SettingsPanel'
import { WidgetFrame } from './components/WidgetFrame'
import { hotkeyLabel } from './hotkeys'
import { useT } from './i18n'
import {
  createNote,
  currentNotebook,
  dismissToast,
  openTodo,
  openWidget,
  shownWidgets,
  updateSettings,
  useApp,
  type Panel
} from './store'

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
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      removeEventListener('mousemove', onMove)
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

  const shown = active ? widgets : pinsVisible ? widgets.filter((w) => w.pinned) : []
  const atTop = settings.dock === 'top'

  return (
    <div className="relative h-full" data-mode={active ? 'active' : 'passive'}>
      {active && <div className="absolute inset-0" style={{ background: `rgb(0 0 0 / ${previewing ? 0 : settings.dim})` }} data-backdrop />}
      {/* Keep the order of the elements fixed: moving one would drop its focus and scroll position. */}
      {shown
        .toSorted((a, b) => a.id.localeCompare(b.id))
        .map((w) => (
          <WidgetFrame key={w.id} widget={w} z={widgets.indexOf(w) + 1} viewport={viewport} />
        ))}
      {active && (
        <div
          className={`pointer-events-none absolute inset-x-0 flex items-center gap-3 p-4 *:pointer-events-auto ${
            atTop ? 'top-0 flex-col-reverse justify-end' : 'bottom-0 flex-col justify-end'
          }`}
          style={{ zIndex: 4000 }}
        >
          <Toasts />
          {!settings.welcomed && <Welcome />}
          {panel === 'notebooks' && <NotebookPanel />}
          {panel === 'settings' && <SettingsPanel />}
          <Dock />
        </div>
      )}
      {!active && (
        <div className="absolute inset-x-0 top-4 flex justify-center">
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

function Dock(): ReactNode {
  const t = useT()
  const panel = useApp((s) => s.panel)
  const hotkeys = useApp((s) => s.data.settings.hotkeys)
  const notebook = useApp(currentNotebook)
  const playing = useApp((s) => s.game !== null)
  const togglePanel = (name: Panel): void => useApp.setState({ panel: panel === name ? null : name })
  const withKey = (label: string, key: string): string => (key ? `${label} (${hotkeyLabel(key)})` : label)
  const name = notebook ? notebook.name.trim() || t('untitledNotebook') : t('shared')
  return (
    <nav className="panel flex items-center gap-1 p-1.5">
      <button
        type="button"
        className="icon-btn h-12! w-auto! max-w-56 grid-cols-[auto_1fr_auto] gap-2 px-3 text-left"
        title={`${t('notebook')}: ${name}`}
        aria-label={`${t('notebook')}: ${name}`}
        aria-pressed={panel === 'notebooks'}
        onClick={() => togglePanel('notebooks')}
      >
        <BookOpen size="1.4em" strokeWidth={1.8} />
        <span className="min-w-0">
          <span className="block text-xs">{t('notebook')}</span>
          <span className="block truncate font-semibold">{name}</span>
        </span>
        <ChevronsUpDown size="1em" className="opacity-60" />
      </button>
      <span className="mx-1 h-8 w-px bg-base-300" />
      <DockButton icon={StickyNote} text={t('dockNote')} label={withKey(t('newNote'), hotkeys.newNote)} onClick={() => createNote()} />
      <DockButton icon={ListTodo} text={t('todo')} onClick={openTodo} />
      <DockButton icon={CalcIcon} text={t('calc')} onClick={() => openWidget('calc')} />
      <DockButton icon={Camera} text={t('dockCapture')} label={withKey(t('capture'), hotkeys.captureRegion)} onClick={() => window.gs.capture()} />
      <DockButton icon={Settings} text={t('settings')} pressed={panel === 'settings'} onClick={() => togglePanel('settings')} />
      <button
        type="button"
        className="btn btn-primary ml-1 h-12"
        title={withKey(t(playing ? 'backToGame' : 'close'), hotkeys.toggle)}
        onClick={() => window.gs.setMode('passive')}
      >
        {playing && <Gamepad2 size="1.2em" />}
        {t(playing ? 'backToGame' : 'close')}
      </button>
    </nav>
  )
}

function Welcome(): ReactNode {
  const t = useT()
  const hotkeys = useApp((s) => s.data.settings.hotkeys)
  return (
    <section className="panel w-[30rem] max-w-[94vw] space-y-3 p-5" style={{ '--panel-opacity': '100%' } as React.CSSProperties}>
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
  return (
    <div className="flex flex-col items-center gap-2" role="status">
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
