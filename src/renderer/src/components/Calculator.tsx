import { Copy, Delete } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { evaluate, formatNumber } from '../../../shared/calc'
import { useT } from '../i18n'
import { toast } from '../store'
import { IconButton } from './common'

const KEYS = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '%', '=']

const STARTS_NUMBER = /^[\d.(]$/
const atEnd = (el: HTMLInputElement): boolean => el.selectionStart === el.value.length

interface Entry {
  id: number
  input: string
  result: number
}

// Kept outside the component so that closing the window does not clear it.
let savedHistory: Entry[] = []
let savedInput = ''

export function Calculator(): ReactNode {
  const t = useT()
  const [input, setInputState] = useState(savedInput)
  const [history, setHistory] = useState(savedHistory)
  const [error, setError] = useState(false)
  // The input still shows the last result, so a number typed now starts a new calculation.
  const [fresh, setFresh] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const ans = history.at(-1)?.result ?? 0

  const setInput = (value: string): void => {
    savedInput = value
    setInputState(value)
    setFresh(false)
    setError(false)
  }

  let preview: number | undefined
  try {
    if (input.trim()) preview = evaluate(input, ans)
  } catch {
    // Still typing.
  }

  const submit = (): void => {
    if (!input.trim()) return
    if (preview === undefined) {
      setError(true)
      return
    }
    savedHistory = [...history.slice(-49), { id: Date.now(), input, result: preview }]
    setHistory(savedHistory)
    setInput(formatNumber(preview, false))
    setFresh(true)
  }

  const press = (key: string): void => {
    const el = field.current!
    if (key === 'C') setInput('')
    else if (key === '=') submit()
    else {
      const over = fresh && atEnd(el) && STARTS_NUMBER.test(key)
      const start = over ? 0 : el.selectionStart ?? input.length
      const end = el.selectionEnd ?? input.length
      const [from, to, text] = key === 'back' ? [start === end ? Math.max(0, start - 1) : start, end, ''] : [start, end, key]
      setInput(input.slice(0, from) + text + input.slice(to))
      requestAnimationFrame(() => el.setSelectionRange(from + text.length, from + text.length))
    }
    el.focus()
  }

  const copy = async (): Promise<void> => {
    if (preview === undefined) return
    await navigator.clipboard.writeText(formatNumber(preview, false))
    toast('copied')
  }

  return (
    <div className="flex h-full flex-col gap-2 px-3 pt-1 pb-3">
      <ol className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto text-right text-sm">
        {history.toReversed().map((h) => (
          <li key={h.id}>
            <button
              type="button"
              className="w-full cursor-pointer rounded px-1 text-right break-all hover:bg-base-content/10"
              title={t('calcHistory')}
              onClick={() => {
                setInput(h.input)
                field.current?.focus()
              }}
            >
              <span className="text-base-content/70">{h.input} = </span>
              {formatNumber(h.result)}
            </button>
          </li>
        ))}
      </ol>
      <div className="rounded-field bg-base-200 px-2 py-1.5">
        <input
          ref={field}
          autoFocus
          className="w-full bg-transparent text-right text-xl tabular-nums outline-none!"
          value={input}
          aria-label={t('calcInput')}
          aria-invalid={error}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' || e.key === '=') {
              e.preventDefault()
              submit()
            } else if (fresh && atEnd(e.currentTarget) && STARTS_NUMBER.test(e.key) && !e.ctrlKey && !e.altKey) {
              e.preventDefault()
              setInput(e.key)
            } else if (e.key === 'Escape' && input) {
              e.stopPropagation()
              setInput('')
            }
          }}
        />
        <div className="flex h-7 items-center justify-end gap-1 tabular-nums">
          {error ? (
            <span className="text-sm text-error">{t('calcError')}</span>
          ) : (
            preview !== undefined && (
              <>
                <output className="truncate text-base-content/80">= {formatNumber(preview)}</output>
                <IconButton icon={Copy} label={t('copy')} className="size-6!" onClick={() => void copy()} />
              </>
            )
          )}
          <IconButton icon={Delete} label={t('delete')} className="size-6!" onClick={() => press('back')} />
        </div>
      </div>
      {/* The keys get lower before any of them is cut off. */}
      <div className="grid min-h-0 shrink grid-cols-4 grid-rows-[repeat(5,minmax(1.5rem,2.5rem))] gap-1.5">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            className={`btn h-full min-h-0 p-0 text-lg font-medium ${
              key === '=' ? 'btn-primary' : /[\d.]/.test(key) ? '' : 'bg-base-300'
            }`}
            onClick={() => press(key)}
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  )
}
