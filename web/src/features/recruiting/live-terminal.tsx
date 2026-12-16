import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type { AttemptTerminal } from './api/client.js'
import { messages } from './messages.js'

const text = messages.live.terminal

type Link = 'connecting' | 'open' | 'lost' | 'ended' | 'replay'

const linkDot: Partial<Record<Link, Status>> = { open: 'ok', connecting: 'warn', lost: 'risk' }

function terminalTheme(host: HTMLElement, screen: HTMLElement) {
  const surface = getComputedStyle(host.closest('.rc-live-term') ?? host).backgroundColor
  return { background: surface, foreground: getComputedStyle(screen).color, cursor: surface }
}

const TIME_OVER_CODE = 4000

export function LiveTerminal({ source }: { source: AttemptTerminal }) {
  const host = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const [link, setLink] = useState<Link>(source.kind === 'replay' ? 'replay' : 'connecting')
  const url = source.kind === 'socket' ? source.url : null
  const replay = source.kind === 'replay' ? source.text : null

  useEffect(() => {
    if (!host.current || !screen.current) return
    const term = new Terminal({
      disableStdin: true,
      cursorBlink: false,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      theme: terminalTheme(host.current, screen.current),
      scrollback: 5000,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(screen.current)
    fit.fit()
    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(host.current)
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    let closed = false
    const connect = (address: string) => {
      setLink('connecting')
      socket = new WebSocket(address)
      socket.onopen = () => {
        attempts = 0
        setLink('open')
        term.reset()
      }
      socket.onmessage = (event) => term.write(typeof event.data === 'string' ? event.data : '')
      socket.onclose = (event) => {
        if (closed) return
        if (event.code === TIME_OVER_CODE) {
          setLink('ended')
          return
        }
        setLink('lost')
        attempts += 1
        retry = setTimeout(() => connect(address), Math.min(15_000, 1_000 * 2 ** Math.min(attempts, 4)))
      }
    }
    if (url) connect(url)
    else if (replay !== null) {
      setLink('replay')
      term.write(replay)
    }
    return () => {
      closed = true
      clearTimeout(retry)
      observer.disconnect()
      socket?.close()
      term.dispose()
    }
  }, [url, replay])

  return (
    <section className="rc-live-term" aria-label={text.label}>
      <header className="rc-live-term-head">
        <p className="rc-live-term-note">{text.readOnly}</p>
        <span className={`rc-live-link ${link}`} aria-live="polite">
          {linkDot[link] ? <StatusDot status={linkDot[link]} /> : null}
          {text[link]}
        </span>
      </header>
      <div className="rc-live-term-host" ref={host}>
        <div className="rc-live-term-screen" ref={screen} />
      </div>
    </section>
  )
}
