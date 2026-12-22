import { Globe } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { EmptyState } from '../../ui/empty-state.js'
import type { AttemptBrowser } from './api/client.js'
import { screenSource } from './live.js'
import { messages } from './messages.js'

const text = messages.live.browser
const RETRY_MS = 2_000

export type BrowserSource = 'own' | 'agent'
export type BrowserScreen = { image: string | null; url: string | null; title: string }
export type BrowserState = {
  linked: boolean
  screens: Record<BrowserSource, BrowserScreen>
  agentOpen: boolean
}

export const noBrowser: BrowserState = {
  linked: false,
  screens: { own: { image: null, url: null, title: '' }, agent: { image: null, url: null, title: '' } },
  agentOpen: false,
}

type Message = {
  type: string
  image?: string
  url?: string | null
  title?: string
  agent?: { url: string; title: string } | null
}

export function readBrowser(state: BrowserState, source: BrowserSource, message: Message): BrowserState {
  const change = (target: BrowserSource, next: Partial<BrowserScreen>): BrowserState => ({
    ...state,
    screens: { ...state.screens, [target]: { ...state.screens[target], ...next } },
  })
  if (message.type === 'frame' && message.image) return change(source, { image: message.image })
  if (message.type === 'page' && source === 'own')
    return change('own', { url: message.url ?? null, title: message.title ?? '' })
  if (message.type === 'status') {
    const { agent } = message
    const next = change('agent', agent ? { url: agent.url, title: agent.title } : noBrowser.screens.agent)
    return { ...next, agentOpen: Boolean(agent) }
  }
  return state
}

export function BrowserView({
  state,
  source,
  onSource,
}: {
  state: BrowserState
  source: BrowserSource
  onSource: (next: BrowserSource) => void
}) {
  const screen = state.screens[source]
  const open = screen.url !== null
  return (
    <div className="rc-live-browser">
      <div className="rc-live-bar">
        <ChoiceGroup
          label={text.whose}
          value={source}
          onChange={onSource}
          choices={[
            { id: 'own', label: text.own },
            { id: 'agent', label: text.agent },
          ]}
        />
        {open ? <code>{screen.url}</code> : null}
      </div>
      {open && screen.image ? (
        <div className="rc-live-screen">
          <img
            src={screenSource(screen.image)}
            alt={interpolate(text.alt[source], { title: screen.title || text.untitled })}
          />
          <p>{text.sameScreen}</p>
        </div>
      ) : (
        <EmptyState
          icon={Globe}
          title={open || !state.linked ? text.waiting : text.none[source]}
          text={open || !state.linked ? undefined : text.noneText[source]}
        />
      )}
    </div>
  )
}

export function LiveBrowserPane({ source: feed }: { source: AttemptBrowser }) {
  const [state, setState] = useState(noBrowser)
  const [source, setSource] = useState<BrowserSource>('own')
  const viewing = useRef<BrowserSource>('own')
  const socket = useRef<WebSocket | null>(null)
  const url = feed.kind === 'socket' ? feed.url : null

  useEffect(() => {
    if (feed.kind === 'replay') void feed.load().then(setState)
  }, [feed])

  useEffect(() => {
    if (!url) return
    let closed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      const current = new WebSocket(url)
      socket.current = current
      current.onopen = () => {
        setState((before) => ({ ...before, linked: true }))
        if (viewing.current === 'agent') current.send(JSON.stringify({ type: 'view', source: 'agent' }))
      }
      current.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as Message
        setState((before) => readBrowser(before, viewing.current, message))
      }
      current.onclose = () => {
        setState((before) => ({ ...before, linked: false }))
        if (!closed) retry = setTimeout(connect, RETRY_MS)
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      socket.current?.close()
    }
  }, [url])

  const choose = (next: BrowserSource) => {
    viewing.current = next
    setSource(next)
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(JSON.stringify({ type: 'view', source: next }))
  }

  return <BrowserView state={state} source={source} onSource={choose} />
}
