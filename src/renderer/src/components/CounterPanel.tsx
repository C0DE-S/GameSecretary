import { Check, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Counter } from '../../../shared/types'
import { useT } from '../i18n'
import { counterName, createCounter, deleteCounter, shownCounters, updateCounter, useApp, useInFront } from '../store'
import { IconButton } from './common'

export function CounterPanel(): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const data = useApp((s) => s.data)
  const counters = shownCounters(data)
  const inFront = useInFront('counter')
  const [draft, setDraft] = useState('')
  return (
    <div className={`flex flex-col ${active ? 'h-full' : ''}`}>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2">
        {counters.map((counter) => (
          <Row key={counter.id} counter={counter} active={active} />
        ))}
        {!counters.length && active && <li className="px-2 py-2 text-sm text-base-content/70">{t('counterEmpty')}</li>}
      </ul>
      {active && (
        <form
          className="flex items-center gap-1 border-t border-base-300 p-2"
          onSubmit={(e) => {
            e.preventDefault()
            createCounter(draft.trim())
            setDraft('')
          }}
        >
          <input
            autoFocus={inFront}
            className="input input-sm min-w-0 flex-1"
            placeholder={t('counterInput')}
            aria-label={t('counterInput')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <IconButton icon={Plus} label={t('counterAdd')} type="submit" />
        </form>
      )}
    </div>
  )
}

/** A number that can be typed over. */
function NumberField({ value, label, placeholder, className, onChange }: {
  value: number
  label: string
  placeholder?: string
  className: string
  onChange: (value: number) => void
}): ReactNode {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      inputMode="numeric"
      className={`rounded bg-transparent tabular-nums ${className}`}
      value={text ?? (value || !placeholder ? String(value) : '')}
      placeholder={placeholder}
      aria-label={label}
      title={label}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const typed = (text ?? '').normalize('NFKC').replace(/,/g, '').trim()
        const next = Number(typed)
        if (text !== null && Number.isFinite(next)) onChange(Math.round(Math.min(1e9, Math.max(-1e9, next))))
        setText(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
      }}
    />
  )
}

function Row({ counter, active }: { counter: Counter; active: boolean }): ReactNode {
  const t = useT()
  const usable = useApp((s) => s.mode === 'active' || s.data.settings.clickablePins)
  const { value, target } = counter
  const reached = target > 0 && value >= target
  const name = counterName(counter)
  const change = (patch: Partial<Counter>): void => updateCounter(counter.id, patch)
  return (
    <li className="group flex items-center gap-1 rounded-field px-1 py-0.5" data-counter aria-label={name}>
      {active ? (
        <input
          className="min-w-0 flex-1 rounded bg-transparent px-1 placeholder:text-base-content/70"
          value={counter.name}
          placeholder={name}
          aria-label={t('name')}
          onChange={(e) => change({ name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
      ) : (
        <span className="min-w-0 flex-1 truncate px-1">{name}</span>
      )}
      {reached && <Check size="1.2em" className="text-success" aria-label={t('counterReached')} />}
      {active && <IconButton icon={Minus} label={t('counterDown')} onClick={() => change({ value: value - 1 })} />}
      {active ? (
        <NumberField value={value} label={t('counterValue')} className="field-sizing-content min-w-8 text-center text-2xl font-semibold" onChange={(n) => change({ value: n })} />
      ) : (
        <span className="tabular-nums">
          <span className="text-2xl font-semibold">{value}</span>
          {target > 0 && <span className="text-base-content/70"> / {target}</span>}
        </span>
      )}
      {usable && <IconButton icon={Plus} label={t('counterUp')} onClick={() => change({ value: value + 1 })} />}
      {active && (
        <>
          <span className="text-base-content/70">/</span>
          <NumberField
            value={target}
            label={t('counterTarget')}
            placeholder={t('counterTarget')}
            className="w-11 text-sm placeholder:text-base-content/50"
            onChange={(n) => change({ target: Math.max(0, n) })}
          />
          <IconButton icon={RotateCcw} label={t('counterReset')} disabled={!value} onClick={() => change({ value: 0 })} />
          <IconButton icon={X} label={t('delete')} onClick={() => deleteCounter(counter.id, name)} />
        </>
      )}
    </li>
  )
}
