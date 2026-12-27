import { Pause, Play, Repeat, RotateCcw, Timer as TimerIcon, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { isOver, parseDuration, shownTime } from '../../../shared/time'
import type { Timer } from '../../../shared/types'
import { useT } from '../i18n'
import { createTimer, deleteTimer, timerName, toggleTimer, updateTimer, useApp, useInFront } from '../store'
import { IconButton } from './common'

const PRESETS = [1, 3, 5, 10, 30]

/** The time to show, redrawn only when the text changes. */
function useTime(timer: Timer): string {
  const [text, setText] = useState('')
  useEffect(() => {
    const update = (): void => setText(shownTime(timer, Date.now()))
    update()
    if (!timer.startedAt) return
    const clock = setInterval(update, 100)
    return () => clearInterval(clock)
  }, [timer])
  return text || shownTime(timer, Date.now())
}

export function TimerPanel(): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const timers = useApp((s) => s.data.timers)
  const inFront = useInFront('timer')
  const [draft, setDraft] = useState('')
  const duration = parseDuration(draft)
  return (
    <div className={`flex flex-col ${active ? 'h-full' : ''}`}>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2">
        {timers.map((timer) => (
          <Row key={timer.id} timer={timer} active={active} />
        ))}
        {!timers.length && active && <li className="px-2 py-2 text-sm text-base-content/70">{t('timerEmpty')}</li>}
      </ul>
      {active && (
        <div className="space-y-1.5 border-t border-base-300 p-2">
          <div className="flex gap-1">
            {PRESETS.map((n) => (
              <button key={n} type="button" className="btn btn-sm flex-1 px-0 font-normal" onClick={() => createTimer(n * 60_000)}>
                {t('minutes', { n: String(n) })}
              </button>
            ))}
          </div>
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              if (!duration) return
              createTimer(duration)
              setDraft('')
            }}
          >
            <input
              autoFocus={inFront}
              className={`input input-sm min-w-0 flex-1 ${draft && !duration ? 'input-error' : ''}`}
              placeholder={t('timerExample')}
              aria-label={t('timerInput')}
              title={t('timerInput')}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-sm font-normal" disabled={!duration}>
              {t('timerStart')}
            </button>
            <button type="button" className="btn btn-sm font-normal" onClick={() => createTimer(0)}>
              <TimerIcon size="1.1em" /> {t('stopwatch')}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

function Row({ timer, active }: { timer: Timer; active: boolean }): ReactNode {
  const t = useT()
  const usable = useApp((s) => s.mode === 'active' || s.data.settings.clickablePins)
  const time = useTime(timer)
  const over = isOver(timer)
  const name = timerName(timer)
  const started = timer.startedAt > 0 || timer.elapsed > 0
  return (
    <li className={`flex items-center gap-1 rounded-field px-1 py-0.5 ${over ? 'bg-warning/25' : ''}`} data-timer aria-label={name}>
      {active ? (
        <input
          className="min-w-0 flex-1 rounded bg-transparent px-1 placeholder:text-base-content/70"
          value={timer.name}
          placeholder={name}
          aria-label={t('name')}
          onChange={(e) => updateTimer(timer.id, { name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
      ) : (
        <span className="min-w-0 flex-1 truncate px-1">{name}</span>
      )}
      <time className={`text-2xl font-semibold tabular-nums ${timer.startedAt || over ? '' : 'text-base-content/60'}`}>{time}</time>
      {usable && (
        <IconButton
          icon={timer.startedAt ? Pause : Play}
          label={t(timer.startedAt ? 'timerPause' : 'timerStart')}
          onClick={() => toggleTimer(timer)}
        />
      )}
      {active && (
        <>
          <IconButton
            icon={RotateCcw}
            label={t('timerReset')}
            disabled={!started}
            onClick={() => updateTimer(timer.id, { elapsed: 0, startedAt: 0 })}
          />
          {timer.duration > 0 && (
            <IconButton icon={Repeat} label={t('timerRepeat')} pressed={timer.repeat} onClick={() => updateTimer(timer.id, { repeat: !timer.repeat })} />
          )}
          <IconButton icon={X} label={t('delete')} onClick={() => deleteTimer(timer.id, name)} />
        </>
      )}
    </li>
  )
}
