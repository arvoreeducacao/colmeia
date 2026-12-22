import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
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

const FONT_SIZE = 13
const MIN_FONT_SIZE = 6

type Size = { cols: number; rows: number }

export function sizeOf(data: ArrayBuffer): Size | null {
  const message = JSON.parse(new TextDecoder().decode(data)) as { type?: string } & Size
  return message.type === 'size' ? { cols: message.cols, rows: message.rows } : null
}

export function fontFor(fits: Size, size: Size): number {
  const scale = Math.min(1, fits.cols / size.cols, fits.rows / size.rows)
  return Math.max(MIN_FONT_SIZE, Math.floor(FONT_SIZE * scale * 2) / 2)
}

export function LiveTerminal({ source, name }: { source: AttemptTerminal; name: string }) {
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
      fontSize: FONT_SIZE,
      theme: terminalTheme(host.current, screen.current),
      scrollback: 5000,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(screen.current)
    let size: Size | null = null
    const arrange = () => {
      term.options.fontSize = FONT_SIZE
      const fits = fit.proposeDimensions()
      if (!size || !fits) return fit.fit()
      term.options.fontSize = fontFor(fits, size)
      term.resize(size.cols, size.rows)
    }
    arrange()
    const observer = new ResizeObserver(arrange)
    observer.observe(host.current)
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    let closed = false
    const connect = (address: string) => {
      setLink('connecting')
      socket = new WebSocket(address)
      socket.binaryType = 'arraybuffer'
      socket.onopen = () => {
        attempts = 0
        setLink('open')
        term.reset()
      }
      socket.onmessage = (event) => {
        if (typeof event.data === 'string') return term.write(event.data)
        size = sizeOf(event.data) ?? size
        arrange()
      }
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
    <section className="rc-live-term" aria-label={interpolate(text.label, { name })}>
      <header className="rc-live-term-head">
        <p className="rc-live-term-note">
          <b>{name}</b> {text.readOnly}
        </p>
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
