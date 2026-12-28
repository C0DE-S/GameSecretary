import { BookOpen, FolderInput, Gamepad2, ListTodo, Plus, RotateCcw, Search, StickyNote, Tally5, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Notebook } from '../../../shared/types'
import { useT } from '../i18n'
import {
  counterName,
  createNote,
  createNotebook,
  createTodoList,
  currentNotebook,
  deleteDocument,
  deleteNotebook,
  documentOf,
  emptyTrash,
  linkGame,
  moveDocument,
  noteName,
  openWidget,
  restoreDocument,
  switchNotebook,
  toast,
  updateNotebook,
  useApp
} from '../store'
import { IconButton } from './common'

const fold = (s: string): string => s.normalize('NFKC').toLowerCase()

export function NotebookPanel(): ReactNode {
  const t = useT()
  const { notebooks, notes, todoLists, counters, currentNotebookId, settings } = useApp((s) => s.data)
  const draft = useApp((s) => s.draftNotebook)
  const game = useApp((s) => s.game)
  const notebook = useApp(currentNotebook)
  const [query, setQuery] = useState('')
  const [inTrash, setInTrash] = useState(false)
  const trash = useApp((s) => s.data.trash)
  const close = (): void => useApp.setState({ panel: null })

  const nameOf = (b: Notebook | undefined): string => (b ? b.name.trim() || t('untitledNotebook') : t('shared'))
  const listed = [...(draft ? [draft] : []), ...notebooks].sort((a, b) => nameOf(a).localeCompare(nameOf(b), settings.lang))
  const count = (id: string): number => [...notes, ...todoLists, ...counters].filter((d) => d.notebookId === id).length

  const documents = [
    ...notes.map((n) => ({
      kind: 'note' as const,
      id: n.id,
      notebookId: n.notebookId,
      name: noteName(n),
      progress: '',
      text: n.elements.map((e) => (e.type === 'text' ? e.text : '')).join('\n'),
      updatedAt: n.updatedAt
    })),
    ...todoLists.map((l) => ({
      kind: 'todo' as const,
      id: l.id,
      notebookId: l.notebookId,
      name: l.title.trim() || t('untitledTodo'),
      progress: l.items.length ? `${l.items.filter((i) => i.done).length}/${l.items.length}` : '',
      text: l.items.map((i) => i.text).join('\n'),
      updatedAt: l.updatedAt
    }))
  ].sort((a, b) => b.updatedAt - a.updatedAt)

  // A search looks everywhere, because people rarely remember where they wrote something.
  const words = fold(query).split(/\s+/).filter(Boolean)
  const found = words.length
    ? documents.filter((d) => words.every((w) => fold(`${d.name}\n${d.text}`).includes(w)))
    : documents.filter((d) => d.notebookId === currentNotebookId)
  const date = new Intl.DateTimeFormat(settings.lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

  const tab = (id: string, name: string, playing: boolean): ReactNode => (
    <li key={id}>
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 rounded-field px-2 py-1.5 text-left hover:bg-base-content/10 aria-[current]:bg-primary/20"
        aria-current={(!inTrash && id === currentNotebookId) || undefined}
        onClick={() => {
          setInTrash(false)
          setQuery('')
          switchNotebook(id)
        }}
      >
        <BookOpen size="1.1em" className="flex-none opacity-70" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {playing ? (
          <Gamepad2 size="1.1em" className="flex-none text-primary" aria-label={t('playing')} />
        ) : (
          <span className="text-sm text-base-content/70 tabular-nums">{count(id) || ''}</span>
        )}
      </button>
    </li>
  )

  return (
    <section className="panel flex h-[min(30rem,66vh)] min-h-0 w-[46rem] max-w-[94vw] min-w-0" style={{ '--panel-opacity': '100%' } as React.CSSProperties} aria-label={t('notebook')}>
      <div className="flex w-56 max-w-2/5 flex-none flex-col border-r border-base-300 p-2">
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {tab('', t('shared'), false)}
          {listed.map((b) => tab(b.id, nameOf(b), game !== null && b.games.includes(game.key)))}
        </ul>
        <button
          type="button"
          className="mt-2 flex cursor-pointer items-center gap-2 rounded-field px-2 py-1.5 text-left hover:bg-base-content/10 aria-[current]:bg-primary/20"
          aria-current={inTrash || undefined}
          onClick={() => {
            setQuery('')
            setInTrash(true)
          }}
        >
          <Trash2 size="1.1em" className="flex-none opacity-70" />
          <span className="flex-1">{t('trash')}</span>
          <span className="text-sm text-base-content/70 tabular-nums">{trash.length || ''}</span>
        </button>
        <button
          type="button"
          className="btn btn-sm mt-2"
          onClick={() => {
            setInTrash(false)
            createNotebook('')
          }}
        >
          <Plus size="1em" /> {t('newNotebook')}
        </button>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-2">
        <div className="flex items-center gap-1">
          <label className="input input-sm flex-1">
            <Search size="1em" className="opacity-60" />
            <input placeholder={t('search')} aria-label={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <IconButton icon={X} label={t('close')} onClick={close} />
        </div>
        {inTrash && !words.length ? (
          <Trash />
        ) : (
          <>
            {!words.length && <NotebookHead key={currentNotebookId} notebook={notebook} count={count(currentNotebookId)} />}
            <ul className="min-h-0 flex-1 overflow-y-auto py-1">
              {found.map((d) => {
                const Icon = d.kind === 'note' ? StickyNote : ListTodo
                return (
                  <li key={d.id} className="group flex items-center rounded-field hover:bg-base-content/10" data-document>
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-left"
                      onClick={() => {
                        if (d.notebookId) switchNotebook(d.notebookId)
                        openWidget(d.kind, d.id)
                      }}
                    >
                      <Icon size="1.1em" className="flex-none opacity-70" />
                      <span className="min-w-0 flex-1 truncate">{d.name}</span>
                      {d.progress && <span className="flex-none text-sm tabular-nums">{d.progress}</span>}
                      <span className="flex-none text-sm text-base-content/70 tabular-nums">
                        {words.length ? nameOf(notebooks.find((b) => b.id === d.notebookId)) : date.format(d.updatedAt)}
                      </span>
                    </button>
                    <span className="icon-btn relative" title={t('moveTo')}>
                      <FolderInput size="1.15em" strokeWidth={1.9} />
                      <select
                        className="absolute inset-0 cursor-pointer bg-base-100 text-base-content opacity-0"
                        aria-label={`${t('moveTo')}: ${d.name}`}
                        value={d.notebookId}
                        onChange={(e) => moveDocument(d.id, e.target.value)}
                      >
                        <option value="">{t('shared')}</option>
                        {notebooks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {nameOf(b)}
                          </option>
                        ))}
                      </select>
                    </span>
                    <IconButton icon={Trash2} label={t('delete')} onClick={() => deleteDocument(d.kind, d.id, d.name)} />
                  </li>
                )
              })}
              {!found.length && <li className="px-2 py-4 text-base-content/70">{t(words.length ? 'noMatch' : 'libraryEmpty')}</li>}
            </ul>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sm flex-1" onClick={() => createNote()}>
                <Plus size="1em" /> {t('newNote')}
              </button>
              <button type="button" className="btn btn-sm flex-1" onClick={createTodoList}>
                <Plus size="1em" /> {t('newTodo')}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function NotebookHead({ notebook, count }: { notebook: Notebook | undefined; count: number }): ReactNode {
  const t = useT()
  const game = useApp((s) => s.game)
  const draft = useApp((s) => s.draftNotebook?.id === notebook?.id)
  const follow = useApp((s) => s.data.settings.followGame)
  const [confirming, setConfirming] = useState(false)
  if (!notebook) return <p className="px-2 pt-3 pb-1 text-sm text-base-content/70">{t('sharedHint')}</p>

  const name = notebook.name.trim() || t('untitledNotebook')
  const linked = game !== null && notebook.games.includes(game.key)
  if (confirming) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-2 pt-3 pb-1" role="alertdialog" aria-label={t('deleteNotebook')}>
        <p className="w-full">{t('confirmDelete', { name, count: String(count) })}</p>
        <button type="button" className="btn btn-error btn-sm" onClick={() => deleteNotebook(notebook.id, name)}>
          {t('delete')}
        </button>
        <button type="button" autoFocus className="btn btn-sm" onClick={() => setConfirming(false)}>
          {t('cancel')}
        </button>
      </div>
    )
  }
  return (
    <div className="px-2 pt-2 pb-1">
      <div className="flex items-center gap-1">
        <input
          // A notebook without a name was just made, so ask for the name first.
          autoFocus={!notebook.name}
          className="input input-sm flex-1 font-semibold"
          value={notebook.name}
          placeholder={t('notebookName')}
          aria-label={t('notebookName')}
          onChange={(e) => updateNotebook(notebook.id, { name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
          }}
        />
        {!draft && (
          <IconButton
            icon={Trash2}
            label={t('deleteNotebook')}
            onClick={() => (count ? setConfirming(true) : deleteNotebook(notebook.id, name))}
          />
        )}
      </div>
      {follow && (
        <p className="flex flex-wrap items-center gap-x-2 pt-1 text-sm text-base-content/70">
          {notebook.games.length > 0 && (
            <>
              {linked ? t('linkedGame', { name: game.name }) : t('linkedAny')}
              {!draft && (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => updateNotebook(notebook.id, { games: [] })}>
                  {t('unlinkGame')}
                </button>
              )}
            </>
          )}
          {game && !linked && (
            <button type="button" className="btn btn-xs" onClick={() => linkGame(notebook.id, game.key)}>
              <Gamepad2 size="1em" /> {t('linkGame', { name: game.name })}
            </button>
          )}
        </p>
      )}
    </div>
  )
}

function Trash(): ReactNode {
  const t = useT()
  const trash = useApp((s) => s.data.trash)
  const lang = useApp((s) => s.data.settings.lang)
  const [confirming, setConfirming] = useState(false)
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' })
  return (
    <>
      <p className="px-2 pt-3 pb-1 text-sm text-base-content/70">{t('trashHint')}</p>
      <ul className="min-h-0 flex-1 overflow-y-auto py-1">
        {trash.toReversed().map(({ document, deletedAt, notebook }) => {
          const { id } = documentOf(document)
          const name =
            document.kind === 'note' ? noteName(document.note)
            : document.kind === 'todo' ? document.list.title.trim() || t('untitledTodo')
            : counterName(document.counter)
          const Icon = { note: StickyNote, todo: ListTodo, counter: Tally5 }[document.kind]
          return (
            <li key={id} className="flex items-center gap-1 rounded-field px-2 py-0.5 hover:bg-base-content/10" data-trashed>
              <Icon size="1.1em" className="mr-1 flex-none opacity-70" />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="max-w-32 truncate text-sm text-base-content/70">{notebook}</span>
              <span className="text-sm whitespace-nowrap text-base-content/70 tabular-nums">{date.format(deletedAt)}</span>
              <IconButton
                icon={RotateCcw}
                label={`${t('restore')}: ${name}`}
                onClick={() => restoreDocument(id) && toast('restored', { values: { name } })}
              />
              <IconButton icon={X} label={`${t('deleteForever')}: ${name}`} onClick={() => emptyTrash(id)} />
            </li>
          )
        })}
        {!trash.length && <li className="px-2 py-4 text-base-content/70">{t('trashEmpty')}</li>}
      </ul>
      {trash.length > 0 &&
        (confirming ? (
          <div className="flex flex-wrap items-center gap-2 px-2 pt-1" role="alertdialog" aria-label={t('trashClear')}>
            <p className="w-full">{t('trashClearConfirm', { count: String(trash.length) })}</p>
            <button
              type="button"
              className="btn btn-error btn-sm"
              onClick={() => {
                emptyTrash()
                setConfirming(false)
              }}
            >
              {t('deleteForever')}
            </button>
            <button type="button" autoFocus className="btn btn-sm" onClick={() => setConfirming(false)}>
              {t('cancel')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-sm self-start" onClick={() => setConfirming(true)}>
            {t('trashClear')}
          </button>
        ))}
    </>
  )
}
