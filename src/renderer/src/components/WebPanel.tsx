import type { WebviewTag } from 'electron'
import { ArrowLeft, ArrowRight, ExternalLink, Home, RotateCw, Search, Star, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { WEB_PARTITION } from '../../../shared/types'
import { toWebUrl } from '../../../shared/web'
import { useT } from '../i18n'
import { currentNotebook, deleteBookmark, focusWidget, setWebUrl, shownBookmarks, toggleBookmark, useApp } from '../store'
import { IconButton } from './common'

export function WebPanel({ widgetId, hidden }: { widgetId: string; hidden: boolean }): ReactNode {
  const t = useT()
  const active = useApp((s) => s.mode === 'active')
  const url = useApp((s) => s.data.webUrl)
  const marked = useApp((s) => shownBookmarks(s.data).some((b) => b.url === s.data.webUrl))
  /** The address the page started from. Later ones are the page's own doing. */
  const [start, setStart] = useState(url)
  const [draft, setDraft] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const [[back, forward], setHistory] = useState([false, false])
  const view = useRef<WebviewTag>(null)

  const open = (input: string): void => {
    const next = toWebUrl(input)
    setDraft(null)
    if (!next) return
    setProblem('')
    // Fails for reasons that did-fail-load reports as well.
    if (start) void view.current?.loadURL(next).catch(() => undefined)
    else setStart(next)
    setWebUrl(next)
  }
  const goHome = (): void => {
    setStart('')
    setWebUrl('')
    setTitle('')
    setProblem('')
    setLoading(false)
    setHistory([false, false])
  }

  useEffect(() => {
    const el = view.current
    if (!start || !el) return
    const moved = (e: { url: string; isMainFrame?: boolean }): void => {
      if (e.isMainFrame === false) return
      setWebUrl(e.url)
      setHistory([el.canGoBack(), el.canGoForward()])
    }
    const began = (): void => {
      setLoading(true)
      setProblem('')
    }
    const failed = (e: { errorCode: number; errorDescription: string; isMainFrame: boolean }): void => {
      // -3 means that another page was opened before this one was there.
      if (e.isMainFrame && e.errorCode !== -3) setProblem(e.errorDescription)
    }
    const listeners = {
      'did-navigate': moved,
      'did-navigate-in-page': moved,
      'did-start-loading': began,
      'did-stop-loading': () => setLoading(false),
      'did-fail-load': failed,
      'page-title-updated': (e: { title: string }) => setTitle(e.title),
      focus: () => focusWidget(widgetId)
    }
    const entries = Object.entries(listeners) as unknown as [string, EventListener][]
    for (const [name, listener] of entries) el.addEventListener(name, listener)
    return () => {
      for (const [name, listener] of entries) el.removeEventListener(name, listener)
    }
  }, [start !== '', widgetId]) // eslint-disable-line

  // A video nobody can see should not go on talking.
  useEffect(() => {
    if (!hidden || !view.current) return
    void view.current.executeJavaScript(`document.querySelectorAll('video, audio').forEach((m) => m.pause())`).catch(() => undefined)
  }, [hidden])

  return (
    <div className="flex h-full flex-col">
      {active && (
        <form
          className="flex items-center gap-0.5 border-b border-base-300 px-1.5 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            open(draft ?? url)
            ;(document.activeElement as HTMLElement | null)?.blur()
          }}
        >
          <IconButton icon={ArrowLeft} label={t('webBack')} disabled={!back} onClick={() => view.current?.goBack()} />
          <IconButton icon={ArrowRight} label={t('webForward')} disabled={!forward} onClick={() => view.current?.goForward()} />
          <IconButton
            icon={loading ? X : RotateCw}
            label={t(loading ? 'webStop' : 'webReload')}
            disabled={!start}
            onClick={() => (loading ? view.current?.stop() : view.current?.reload())}
          />
          <IconButton icon={Home} label={t('webHome')} disabled={!start} onClick={goHome} />
          <input
            className="input input-sm mx-1 min-w-0 flex-1"
            placeholder={t('webAddress')}
            aria-label={t('webAddress')}
            autoFocus={!start}
            value={draft ?? url}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setDraft(null)}
          />
          <IconButton
            icon={Star}
            label={t(marked ? 'webUnmark' : 'webMark')}
            pressed={marked}
            disabled={!start}
            className={marked ? '[&_svg]:fill-current' : ''}
            onClick={() => toggleBookmark(url, title)}
          />
          <IconButton icon={ExternalLink} label={t('webExternal')} disabled={!start} onClick={() => window.gs.openExternal(url)} />
        </form>
      )}
      <div className="relative min-h-0 flex-1">
        {start ? (
          // eslint-disable-next-line react/no-unknown-property
          <webview
            ref={view as unknown as React.Ref<HTMLWebViewElement>}
            src={start}
            partition={WEB_PARTITION}
            // Not a boolean property for React, which would leave it out.
            {...({ allowpopups: 'true' } as object)}
            className="flex size-full bg-white"
          />
        ) : (
          <StartPage onOpen={open} />
        )}
        {problem && (
          <div className="absolute inset-0 grid place-content-center gap-2 bg-base-100 p-4 text-center" role="alert">
            <p>{t('webProblem')}</p>
            <p className="text-sm text-base-content/70">{problem}</p>
          </div>
        )}
      </div>
    </div>
  )
}

function StartPage({ onOpen }: { onOpen: (input: string) => void }): ReactNode {
  const t = useT()
  const data = useApp((s) => s.data)
  const name = useApp((s) => currentNotebook(s)?.name.trim())
  const bookmarks = shownBookmarks(data)
  return (
    <div className="h-full overflow-y-auto p-3">
      {name && (
        <button type="button" className="btn btn-sm mb-3" onClick={() => onOpen(t('webGuideQuery', { name }))}>
          <Search size="1em" /> {t('webGuide', { name })}
        </button>
      )}
      <ul>
        {bookmarks.map((b) => (
          <li key={b.id} className="group flex items-center rounded-field hover:bg-base-content/10" data-bookmark>
            <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-left" title={b.url} onClick={() => onOpen(b.url)}>
              <Star size="1.1em" className="flex-none opacity-70" />
              <span className="truncate">{b.title || b.url}</span>
            </button>
            <IconButton icon={X} label={`${t('webUnmark')}: ${b.title || b.url}`} onClick={() => deleteBookmark(b.id)} />
          </li>
        ))}
      </ul>
      <p className="px-1 py-1 text-sm text-base-content/70">{t(bookmarks.length ? 'webMarksHint' : 'webEmpty')}</p>
    </div>
  )
}
