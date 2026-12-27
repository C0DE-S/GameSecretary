import { ListTodo, Plus, StickyNote, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useT } from '../i18n'
import { createNote, createTodoList, deleteDocument, noteTitle, openWidget, useApp } from '../store'
import { IconButton } from './common'

export function LibraryPanel(): ReactNode {
  const t = useT()
  const notes = useApp((s) => s.data.notes)
  const lists = useApp((s) => s.data.todoLists)
  const lang = useApp((s) => s.data.settings.lang)
  const [query, setQuery] = useState('')
  const close = (): void => useApp.setState({ panel: null })

  const all = [
    ...notes.map((n) => ({
      kind: 'note' as const,
      id: n.id,
      name: noteTitle(n) || t('untitledNote'),
      text: n.elements.map((e) => (e.type === 'text' ? e.text : '')).join('\n'),
      updatedAt: n.updatedAt
    })),
    ...lists.map((l) => ({
      kind: 'todo' as const,
      id: l.id,
      name: l.title.trim() || t('untitledTodo'),
      text: l.items.map((i) => i.text).join('\n'),
      updatedAt: l.updatedAt
    }))
  ].sort((a, b) => b.updatedAt - a.updatedAt)

  const fold = (s: string): string => s.normalize('NFKC').toLowerCase()
  const words = fold(query).split(/\s+/).filter(Boolean)
  const found = all.filter((d) => words.every((w) => fold(`${d.name}\n${d.text}`).includes(w)))
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

  return (
    <section className="panel flex max-h-[min(34rem,70vh)] w-96 flex-col" aria-label={t('library')}>
      <div className="flex items-center gap-1 p-2">
        <input
          autoFocus
          className="input input-sm flex-1"
          placeholder={t('search')}
          aria-label={t('search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <IconButton icon={X} label={t('close')} onClick={close} />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2">
        {found.map((d) => {
          const Icon = d.kind === 'note' ? StickyNote : ListTodo
          return (
            <li key={d.id} className="group flex items-center rounded-field hover:bg-base-content/10">
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-left"
                onClick={() => {
                  openWidget(d.kind, d.id)
                  close()
                }}
              >
                <Icon size="1.1em" className="flex-none opacity-70" />
                <span className="flex-1 truncate">{d.name}</span>
                <time className="flex-none text-sm text-base-content/70 tabular-nums">{date.format(d.updatedAt)}</time>
              </button>
              <IconButton
                icon={Trash2}
                label={t('delete')}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => deleteDocument(d.kind, d.id, d.name)}
              />
            </li>
          )
        })}
        {!found.length && <li className="px-2 py-4 text-base-content/70">{t(all.length ? 'noMatch' : 'libraryEmpty')}</li>}
      </ul>
      <div className="flex gap-2 p-2">
        <button type="button" className="btn btn-sm flex-1" onClick={() => (createNote(), close())}>
          <Plus size="1em" /> {t('newNote')}
        </button>
        <button type="button" className="btn btn-sm flex-1" onClick={() => (createTodoList(), close())}>
          <Plus size="1em" /> {t('newTodo')}
        </button>
      </div>
    </section>
  )
}
