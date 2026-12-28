import { X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { DEFAULT_HOTKEYS, SCALES, defaultSettings, normalizeSettings } from '../../../shared/state'
import { FONT_STYLES, HOTKEY_ACTIONS, MENU_ITEMS, type HotkeyAction, type MenuItem, type Settings, type ThemeOverrides } from '../../../shared/types'
import { acceleratorFrom, hotkeyLabel, isReserved } from '../hotkeys'
import { useT, type Key } from '../i18n'
import { saveNow, toast, updateSettings, useApp } from '../store'
import { chime } from '../sound'
import { DARK_THEMES, LIGHT_THEMES, THEMES, isFontStyle, isReadable, pickLook } from '../theme'
import { IconButton, TransparencySlider } from './common'

const TABS = ['tabLook', 'tabKeys', 'tabGeneral'] as const

export function SettingsPanel(): ReactNode {
  const t = useT()
  const previewing = useApp((s) => s.previewing === 'all')
  const [tab, setTab] = useState<(typeof TABS)[number]>('tabLook')
  return (
    <section
      className="panel flex h-[min(42rem,80vh)] min-h-0 w-[34rem] max-w-[94vw] min-w-0 flex-col"
      // Solid for reading, except while the transparency is being tried out.
      style={previewing ? undefined : ({ '--panel-opacity': '100%' } as React.CSSProperties)}
      aria-label={t('settings')}
    >
      <div className="flex items-center gap-2 p-2">
        <div role="tablist" className="tabs tabs-border flex-1">
          {TABS.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={tab === name} className={`tab ${tab === name ? 'tab-active' : ''}`} onClick={() => setTab(name)}>
              {t(name)}
            </button>
          ))}
        </div>
        <IconButton icon={X} label={t('close')} onClick={() => useApp.setState({ panel: null })} />
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pt-2 pb-5">
        {tab === 'tabLook' && <Look />}
        {tab === 'tabKeys' && <Hotkeys />}
        {tab === 'tabGeneral' && <General />}
      </div>
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }): ReactNode {
  const id = useId()
  return (
    <div className="flex items-center gap-4">
      <label htmlFor={id} className="flex-1">
        {label}
        {hint && <span className="block text-sm text-base-content/70">{hint}</span>}
      </label>
      {children(id)}
    </div>
  )
}

function Slider({ label, value, min, max, step, format, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (n: number) => string
  onChange: (n: number) => void
}): ReactNode {
  return (
    <Row label={label}>
      {(id) => (
        <>
          <input id={id} type="range" className="range range-xs range-primary w-44" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
          <span className="w-12 text-right text-sm tabular-nums">{format(value)}</span>
        </>
      )}
    </Row>
  )
}

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
}): ReactNode {
  return (
    <Row label={label}>
      {(id) => (
        <select id={id} className="select select-sm w-56" value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      )}
    </Row>
  )
}

const ITEM_NAMES: Record<MenuItem, Key> = {
  note: 'dockNote',
  todo: 'todo',
  calc: 'calc',
  timer: 'timer',
  counter: 'counter',
  web: 'web',
  capture: 'dockCapture',
  clock: 'clock'
}

/** "2026-12-28_153000.json" as a date in the user's language. */
function backupDate(name: string, lang: string): string {
  const [, day, h, m] = /^(\d{4}-\d\d-\d\d)(?:_(\d\d)(\d\d))?/.exec(name) ?? []
  const date = new Date(`${day}T${h ?? '00'}:${m ?? '00'}`)
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: h ? 'short' : undefined }).format(date)
}

function Backup(): ReactNode {
  const t = useT()
  const lang = useApp((s) => s.data.settings.lang)
  const [names, setNames] = useState<string[]>([])
  /** What is waiting for a yes: a backup by name, or a file still to be chosen. */
  const [asking, setAsking] = useState<string | null>(null)
  useEffect(() => void window.gs.listBackups().then(setNames), [])

  const exportData = async (): Promise<void> => {
    await saveNow()
    const done = await window.gs.exportData()
    if (done !== null) toast(done ? 'exported' : 'errorExport', { error: !done })
  }
  const replace = async (name: string): Promise<void> => {
    setAsking(null)
    await saveNow()
    const done = await (name ? window.gs.restoreBackup(name) : window.gs.importData())
    if (done === false) toast('errorImport', { error: true })
  }

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 font-semibold">{t('backup')}</legend>
      <p className="text-sm text-base-content/70">{t('backupHint')}</p>
      {asking === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => void exportData()}>
            {t('exportData')}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setAsking('')}>
            {t('importData')}
          </button>
          {names.length > 0 && (
            <select className="select select-sm w-auto" aria-label={t('restoreBackup')} value="" onChange={(e) => setAsking(e.target.value)}>
              <option value="">{t('restoreBackup')}</option>
              {names.map((name) => (
                <option key={name} value={name}>
                  {backupDate(name, lang)}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.gs.openDataFolder()}>
            {t('dataFolder')}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2" role="alertdialog" aria-label={t('backup')}>
          <p className="w-full">{asking ? t('confirmRestore', { date: backupDate(asking, lang) }) : t('confirmImport')}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void replace(asking)}>
            {t(asking ? 'replaceData' : 'chooseFile')}
          </button>
          <button type="button" autoFocus className="btn btn-sm" onClick={() => setAsking(null)}>
            {t('cancel')}
          </button>
        </div>
      )}
    </fieldset>
  )
}

const percent = (n: number): string => `${Math.round(n * 100)}%`

function MenuItems(): ReactNode {
  const t = useT()
  const hidden = useApp((s) => s.data.settings.hiddenItems)
  return (
    <fieldset>
      <legend className="mb-1.5">{t('menuItems')}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {MENU_ITEMS.map((item) => (
          <label key={item} className="flex cursor-pointer items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-sm"
              checked={!hidden.includes(item)}
              onChange={(e) =>
                updateSettings({ hiddenItems: e.target.checked ? hidden.filter((i) => i !== item) : [...hidden, item] })
              }
            />
            {t(ITEM_NAMES[item])}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

declare global {
  interface Window {
    /** Needs a click just before, such as the one that opened the settings. */
    queryLocalFonts?: () => Promise<{ family: string }[]>
  }
}

let installedFonts: Promise<string[]> | undefined

function FontChoice(): ReactNode {
  const t = useT()
  const font = useApp((s) => s.data.settings.font)
  const [families, setFamilies] = useState<string[]>([])
  useEffect(() => {
    installedFonts ??= (window.queryLocalFonts?.() ?? Promise.resolve([])).then(
      (fonts) => [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b)),
      () => {
        installedFonts = undefined
        return []
      }
    )
    void installedFonts.then(setFamilies)
  }, [])
  const own = isFontStyle(font) || families.includes(font) ? families : [font, ...families]
  return (
    <Row label={t('font')}>
      {(id) => (
        <select id={id} className="select select-sm w-56" value={font} onChange={(e) => updateSettings({ font: e.target.value })}>
          {FONT_STYLES.map((style) => (
            <option key={style} value={style}>
              {t(`font_${style}`)}
            </option>
          ))}
          {own.length > 0 && (
            <optgroup label={t('fontInstalled')}>
              {own.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      )}
    </Row>
  )
}

function Look(): ReactNode {
  const t = useT()
  const settings = useApp((s) => s.data.settings)
  const { overrides } = settings
  const override = (patch: Partial<ThemeOverrides>): void => updateSettings({ overrides: { ...overrides, ...patch } })

  const exportLook = (): void => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(pickLook(settings), null, 2)], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: 'gamesecretary-look.json' })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const importLook = async (file: File | undefined): Promise<void> => {
    if (!file) return
    try {
      const value: unknown = JSON.parse(await file.text())
      if (!value || typeof value !== 'object' || !('theme' in value) || !THEMES.includes(value.theme as string)) throw new Error()
      updateSettings(pickLook(normalizeSettings({ ...settings, ...value }, settings.lang)))
    } catch {
      toast('errorTheme', { error: true })
    }
  }

  const colors: [keyof ThemeOverrides & ('base' | 'content' | 'primary'), Key][] = [
    ['base', 'colorBase'],
    ['content', 'colorContent'],
    ['primary', 'colorPrimary']
  ]

  return (
    <>
      {!isReadable(settings) && (
        <div className="flex items-center gap-3 rounded-md p-2" style={{ background: '#ffffff', color: '#111111' }} role="alert">
          <span className="flex-1">{t('unreadable')}</span>
          <button type="button" className="btn btn-sm" style={{ background: '#111111', color: '#ffffff' }} onClick={() => override({ base: '', content: '' })}>
            {t('followTheme')}
          </button>
        </div>
      )}
      <div className="space-y-3">
        <FontChoice />
        {/* A list instead of a slider: the panel itself changes size, so a slider would move away from the mouse. */}
        <Choice
          label={t('scale')}
          value={String(settings.scale)}
          options={SCALES.map((n) => [String(n), percent(n)])}
          onChange={(scale) => updateSettings({ scale: Number(scale) })}
        />
        <Row label={t('panelOpacity')}>
          {(id) => (
            <TransparencySlider
              id={id}
              target="all"
              label={t('panelOpacity')}
              opacity={settings.panelOpacity}
              min={0.4}
              className="w-44"
              onChange={(panelOpacity) => updateSettings({ panelOpacity })}
            />
          )}
        </Row>
        <Row label={t('solidText')} hint={t('solidTextHint')}>
          {(id) => <input id={id} type="checkbox" className="toggle toggle-primary" checked={settings.solidText} onChange={(e) => updateSettings({ solidText: e.target.checked })} />}
        </Row>
        <Slider label={t('dim')} value={settings.dim} min={0} max={0.8} step={0.05} format={percent} onChange={(dim) => updateSettings({ dim })} />
        <Choice label={t('dock')} value={settings.dock} options={[['bottom', t('dockBottom')], ['top', t('dockTop')], ['left', t('dockLeft')], ['right', t('dockRight')]]} onChange={(dock) => updateSettings({ dock })} />
        <MenuItems />
      </div>
      {([['darkThemes', DARK_THEMES], ['lightThemes', LIGHT_THEMES]] as const).map(([title, names]) => (
        <fieldset key={title}>
          <legend className="mb-2 font-semibold">{t(title)}</legend>
          <div className="grid grid-cols-3 gap-2">
            {names.map((name) => (
              <button
                key={name}
                type="button"
                data-theme={name}
                aria-pressed={settings.theme === name}
                className={`flex cursor-pointer items-center gap-2 rounded-md border border-base-content/20 bg-base-100 px-2 py-1.5 text-base-content ${
                  settings.theme === name ? 'ring-2 ring-primary ring-offset-2 ring-offset-base-100' : ''
                }`}
                onClick={() => updateSettings({ theme: name })}
              >
                <span className="flex-1 truncate text-left text-sm capitalize">
                  {name === 'secretary-dark' ? t('themeDark') : name === 'secretary-light' ? t('themeLight') : name}
                </span>
                {['bg-primary', 'bg-secondary', 'bg-accent'].map((c) => (
                  <span key={c} className={`h-4 w-1.5 rounded-full ${c}`} />
                ))}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="space-y-3">
        <legend className="mb-2 font-semibold">{t('colors')}</legend>
        {colors.map(([key, label]) => (
          <Row key={key} label={t(label)}>
            {(id) => (
              <>
                {overrides[key] && (
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => override({ [key]: '' })}>
                    {t('followTheme')}
                  </button>
                )}
                <input
                  id={id}
                  type="color"
                  className="h-7 w-12 cursor-pointer rounded border border-base-content/30 bg-transparent"
                  style={{ opacity: overrides[key] ? 1 : 0.45 }}
                  value={overrides[key] || '#808080'}
                  onChange={(e) => override({ [key]: e.target.value })}
                />
              </>
            )}
          </Row>
        ))}
        <Slider label={t('radius')} value={overrides.radius ?? 10} min={0} max={24} step={1} format={(n) => (overrides.radius === null ? '–' : `${n}px`)} onChange={(radius) => override({ radius })} />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={exportLook}>
          {t('exportTheme')}
        </button>
        <label className="btn btn-sm">
          {t('importTheme')}
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void importLook(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-sm"
          // Fixed colors: this is the way out when the chosen ones cannot be read.
          style={{ background: '#ffffff', color: '#111111', borderColor: '#888888' }}
          onClick={() => updateSettings(pickLook(defaultSettings(settings.lang)))}
        >
          {t('resetLook')}
        </button>
      </div>
    </>
  )
}

function Hotkeys(): ReactNode {
  const t = useT()
  const hotkeys = useApp((s) => s.data.settings.hotkeys)
  const failed = useApp((s) => s.failedHotkeys)
  const [recording, setRecording] = useState<HotkeyAction | null>(null)
  const [refused, setRefused] = useState('')

  useEffect(() => {
    setRefused('')
    if (!recording) return
    window.gs.suspendHotkeys(true)
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') return setRecording(null)
      const accelerator = acceleratorFrom(e)
      if (!accelerator) return
      setRefused(isReserved(accelerator) ? accelerator : '')
      if (isReserved(accelerator)) return
      setRecording(null)
      updateSettings({ hotkeys: { ...useApp.getState().data.settings.hotkeys, [recording]: accelerator } })
    }
    addEventListener('keydown', onKey, true)
    return () => {
      removeEventListener('keydown', onKey, true)
      window.gs.suspendHotkeys(false)
    }
  }, [recording])

  return (
    <>
      <div className="space-y-3">
        {HOTKEY_ACTIONS.map((action) => {
          const value = hotkeys[action]
          const duplicate = value && HOTKEY_ACTIONS.some((a) => a !== action && hotkeys[a] === value)
          const problem = refused && recording === action ? t('hkReserved', { keys: hotkeyLabel(refused) }) : duplicate ? t('hkDuplicate') : failed.includes(action) ? t('hkFailed') : ''
          return (
            <div key={action} className="flex items-center gap-2">
              <span className="flex-1">
                {t(`hk_${action}`)}
                {problem && <span className="block text-sm text-error">{problem}</span>}
              </span>
              <button
                type="button"
                className={`btn btn-sm w-48 font-normal ${recording === action ? 'btn-primary' : ''}`}
                aria-label={`${t(`hk_${action}`)}: ${value ? hotkeyLabel(value) : t('hkNone')}`}
                onClick={() => setRecording(recording === action ? null : action)}
                onBlur={() => setRecording((r) => (r === action ? null : r))}
              >
                {recording === action ? t('hkPress') : value ? hotkeyLabel(value) : t('hkNone')}
              </button>
              <IconButton icon={X} label={t('hkClear')} disabled={!value} onClick={() => updateSettings({ hotkeys: { ...hotkeys, [action]: '' } })} />
            </div>
          )
        })}
      </div>
      <p className="text-sm text-base-content/70">{t('hkHint')}</p>
      <button type="button" className="btn btn-sm" onClick={() => updateSettings({ hotkeys: { ...DEFAULT_HOTKEYS } })}>
        {t('hkReset')}
      </button>
    </>
  )
}

function General(): ReactNode {
  const t = useT()
  const settings = useApp((s) => s.data.settings)
  const toggle = (label: Key, key: 'clickablePins' | 'openAtLogin' | 'followGame', hint?: Key): ReactNode => (
    <Row label={t(label)} hint={hint && t(hint)}>
      {(id) => (
        <input id={id} type="checkbox" className="toggle toggle-primary" checked={settings[key]} onChange={(e) => updateSettings({ [key]: e.target.checked } as Partial<Settings>)} />
      )}
    </Row>
  )
  return (
    <>
      <Choice label={t('language')} value={settings.lang} options={[['ja', '日本語'], ['en', 'English']]} onChange={(lang) => updateSettings({ lang })} />
      <Choice label={t('display')} value={settings.display} options={[['cursor', t('displayCursor')], ['primary', t('displayPrimary')]]} onChange={(display) => updateSettings({ display })} />
      {toggle('followGame', 'followGame', 'followGameHint')}
      {toggle('clickablePins', 'clickablePins', 'clickablePinsHint')}
      {toggle('openAtLogin', 'openAtLogin')}
      <Row label={t('gpu')} hint={t('gpuHint')}>
        {(id) => (
          <input
            id={id}
            type="checkbox"
            className="toggle toggle-primary"
            checked={settings.gpu}
            onChange={(e) => {
              updateSettings({ gpu: e.target.checked })
              toast('gpuRestart', { tag: 'gpu', action: { key: 'restart', run: () => window.gs.restart() } })
            }}
          />
        )}
      </Row>
      <Slider
        label={t('volume')}
        value={settings.volume}
        min={0}
        max={1}
        step={0.1}
        format={percent}
        onChange={(volume) => {
          updateSettings({ volume })
          chime(volume)
        }}
      />
      <Backup />
      <Row label={t('webData')} hint={t('webDataHint')}>
        {(id) => (
          <button id={id} type="button" className="btn btn-sm" onClick={() => void window.gs.clearWebData().then(() => toast('webDataCleared'))}>
            {t('webDataClear')}
          </button>
        )}
      </Row>
      <div className="flex items-center gap-4 border-t border-base-300 pt-4">
        <p className="flex-1 text-sm text-base-content/70">{t('quitHint')}</p>
        <button type="button" className="btn btn-sm" onClick={() => window.gs.quit()}>
          {t('quit')}
        </button>
      </div>
      <p className="text-sm text-base-content/70">GameSecretary {__APP_VERSION__}</p>
    </>
  )
}
