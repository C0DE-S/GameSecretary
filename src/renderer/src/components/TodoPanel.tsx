import { GripVertical, ListX, Plus, Repeat, X } from 'lucide-react'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Repeat as RepeatRule, TodoItem, TodoList } from '../../../shared/types'
import { trackDrag } from '../drag'
import { useT } from '../i18n'
import { newId, setItems, toast, updateTodoList, useApp, useInFront } from '../store'
import { IconButton } from './common'

export function TodoPanel({ list }: { list: TodoList }): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const inFront = useInFront(list.id)
  const [draft, setDraft] = useState('')
  const [dragging, setDragging] = useState('')
  const [repeating, setRepeating] = useState(false)
  const rows = useRef<HTMLUListElement>(null)
  const done = list.items.filter((i) => i.done).length

  const update = (id: string, patch: Partial<TodoItem>): void =>
    setItems(list.id, (items) => items.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  const remove = (id: string): void => setItems(list.id, (items) => items.filter((i) => i.id !== id))

  const add = (): void => {
    const text = draft.trim()
    if (!text) return
    setItems(list.id, (items) => [...items, { id: newId(), text, done: false }])
    setDraft('')
    requestAnimationFrame(() => rows.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }))
  }

  const clearDone = (): void => {
    const before = list.items
    setItems(list.id, (items) => items.filter((i) => !i.done))
    toast('clearedDone', { action: { key: 'undo', run: () => setItems(list.id, (items) => {
          // Put the cleared ones back where they were, and keep what was added since.
          const now = [...items]
          before.forEach((item, i) => item.done && !items.some((o) => o.id === item.id) && now.splice(i, 0, item))
          return now
        }) } })
  }

  const startReorder = (e: PointerEvent, id: string): void => {
    if (e.button !== 0) return
    e.preventDefault()
    setDragging(id)
    trackDrag(
      e,
      (_dx, _dy, ev) => {
        // Count the other rows whose middle is above the pointer: that is the new position.
        const others = [...(rows.current?.children ?? [])].filter((el) => (el as HTMLElement).dataset.item !== id)
        const index = others.filter((el) => {
          const r = el.getBoundingClientRect()
          return r.top + r.height / 2 < ev.clientY
        }).length
        setItems(list.id, (items) => {
          const item = items.find((i) => i.id === id)
          return item && items.indexOf(item) !== index ? items.filter((i) => i !== item).toSpliced(index, 0, item) : items
        })
      },
      () => setDragging('')
    )
  }

  return (
    <div className={`flex flex-col ${active ? 'h-full' : ''}`}>
      {list.items.length === 0 && active && <p className="px-4 py-2 text-sm text-base-content/70">{t('todoEmpty')}</p>}
      <ul ref={rows} className="min-h-0 flex-1 overflow-y-auto px-2">
        {list.items.map((item) => (
          <li
            key={item.id}
            data-item={item.id}
            className={`group flex items-start gap-2 rounded-field px-1 py-1 ${dragging === item.id ? 'bg-base-300' : ''}`}
          >
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-sm mt-0.5"
              checked={item.done}
              aria-label={item.text}
              onChange={(e) => update(item.id, { done: e.target.checked })}
            />
            <textarea
              rows={1}
              readOnly={!active}
              className={`field-sizing-content min-w-0 flex-1 resize-none rounded bg-transparent px-1 leading-snug outline-offset-0 ${
                item.done ? 'text-base-content/60 line-through' : ''
              }`}
              value={item.text}
              aria-label={item.text}
              onChange={(e) => update(item.id, { text: e.target.value.replace(/\n/g, ' ') })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
              }}
              onBlur={() => !item.text.trim() && remove(item.id)}
            />
            {active && (
              <span className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                <IconButton icon={X} label={t('delete')} className="size-6!" onClick={() => remove(item.id)} />
                <span
                  className="grid size-6 cursor-grab place-items-center text-base-content/60"
                  title={t('reorder')}
                  data-grip
                  onPointerDown={(e) => startReorder(e, item.id)}
                >
                  <GripVertical size="1.1em" />
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {active && (repeating || list.repeat) && <RepeatSettings list={list} open={repeating} onOpen={() => setRepeating(true)} />}
      {active && (
        <form
          className="flex items-center gap-1 border-t border-base-300 p-2"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <input
            autoFocus={inFront}
            className="input input-sm min-w-0 flex-1"
            placeholder={t('addTodo')}
            aria-label={t('addTodo')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <IconButton icon={Plus} label={t('addTodo')} type="submit" disabled={!draft.trim()} />
          <span className="px-1 text-sm whitespace-nowrap text-base-content/70 tabular-nums">
            {done}/{list.items.length}
          </span>
          <IconButton icon={Repeat} label={t('repeatTitle')} pressed={repeating || !!list.repeat} onClick={() => setRepeating(!repeating)} />
          <IconButton icon={ListX} label={t('clearDone')} disabled={!done} onClick={clearDone} />
        </form>
      )}
    </div>
  )
}

function RepeatSettings({ list, open, onOpen }: { list: TodoList; open: boolean; onOpen: () => void }): ReactNode {
  const t = useT()
  const lang = useApp((s) => s.data.settings.lang)
  const { repeat } = list
  // 2023-01-01 was a Sunday.
  const weekday = (day: number): string => new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(new Date(2023, 0, 1 + day))
  const change = (patch: Partial<RepeatRule>): void =>
    // Counts from now, so that what is ticked already stays ticked until the next time.
    updateTodoList(list.id, { repeat: { every: 'day', hour: 5, day: 1, ...repeat, ...patch }, resetAt: Date.now() })

  if (!open && repeat) {
    return (
      <button type="button" className="cursor-pointer px-3 pb-1.5 text-left text-sm text-base-content/70" onClick={onOpen}>
        {t(repeat.every === 'day' ? 'repeatEveryDay' : 'repeatEveryWeek', { hour: String(repeat.hour), day: weekday(repeat.day) })}
      </button>
    )
  }
  return (
    <div className="space-y-1.5 border-t border-base-300 px-3 py-2 text-sm" role="group" aria-label={t('repeatTitle')}>
      <p className="text-base-content/70">{t('repeatHint')}</p>
      <div className="flex gap-1.5">
        <select
          className="select select-sm w-auto flex-1"
          aria-label={t('repeatTitle')}
          value={repeat?.every ?? ''}
          onChange={(e) => {
            const every = e.target.value as RepeatRule['every'] | ''
            if (every) change({ every })
            else updateTodoList(list.id, { repeat: null })
          }}
        >
          <option value="">{t('repeatNone')}</option>
          <option value="day">{t('repeatDay')}</option>
          <option value="week">{t('repeatWeek')}</option>
        </select>
        {repeat?.every === 'week' && (
          <select className="select select-sm w-auto flex-1" aria-label={t('repeatWeekday')} value={repeat.day} onChange={(e) => change({ day: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => (
              <option key={day} value={day}>
                {weekday(day)}
              </option>
            ))}
          </select>
        )}
        {repeat && (
          <select className="select select-sm w-auto flex-1" aria-label={t('repeatTime')} value={repeat.hour} onChange={(e) => change({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {hour}:00
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  )
}
