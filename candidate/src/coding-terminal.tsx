import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { codingApi, LONG_PASTE_CHARS } from './api.js'

type Link = 'connecting' | 'open' | 'lost'

export function CodingTerminal({ token, active }: { token: string; active: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const [link, setLink] = useState<Link>('connecting')

  useEffect(() => {
    if (!host.current || !screen.current || !active) return
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: 13,
      theme: { background: '#14151f', foreground: '#e8e9f3', cursor: '#e8e9f3' },
      scrollback: 5000,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(screen.current)
    fit.fit()
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    let closed = false
    const send = (message: unknown) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    }
    const connect = () => {
      setLink('connecting')
      socket = new WebSocket(codingApi.terminalUrl(token, window.location.origin))
      socket.onopen = () => {
        attempts = 0
        setLink('open')
        term.reset()
        send({ type: 'resize', cols: term.cols, rows: term.rows })
      }
      socket.onmessage = (event) => term.write(typeof event.data === 'string' ? event.data : '')
      socket.onclose = () => {
        if (closed) return
        setLink('lost')
        attempts += 1
        retry = setTimeout(connect, Math.min(15_000, 1_000 * 2 ** Math.min(attempts, 4)))
      }
    }
    const input = term.onData((data) => {
      send({ type: 'input', data })
      if (data.length >= LONG_PASTE_CHARS)
        void codingApi.paste(token, 'terminal', null, data.length).catch(() => undefined)
    })
    const resized = term.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }))
    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(host.current)
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      observer.disconnect()
      input.dispose()
      resized.dispose()
      socket?.close()
      term.dispose()
    }
  }, [token, active])

  return (
    <section className="c-term" aria-label="Terminal">
      <header className="c-pane-head">
        <h3>Terminal</h3>
        <span className={`c-link ${link}`} aria-live="polite">
          {link === 'open' ? 'Conectado' : link === 'connecting' ? 'Conectando…' : 'Reconectando…'}
        </span>
      </header>
      <div className="c-term-host" ref={host}>
        <div className="c-term-screen" ref={screen} />
      </div>
    </section>
  )
}
