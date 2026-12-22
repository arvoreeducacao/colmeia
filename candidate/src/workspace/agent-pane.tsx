import '@xterm/xterm/css/xterm.css'
import { ArrowClockwise } from '@phosphor-icons/react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { codingApi, LONG_PASTE_CHARS } from '../api.js'
import { say } from '../i18n.js'

type Link = 'connecting' | 'open' | 'lost'

const linkText = (): Record<Link, string> => ({
  connecting: say('Conectando…', 'Connecting…'),
  open: say('Conectado', 'Connected'),
  lost: say('Reconectando…', 'Reconnecting…'),
})
const linkDot: Record<Link, string> = { connecting: 'e-dot', open: 'e-dot ok', lost: 'e-dot warn' }

const ansi = {
  black: '#36383f',
  red: '#f0958b',
  green: '#6cc9a1',
  yellow: '#e3b765',
  blue: '#8fb2ff',
  magenta: '#c9a4ea',
  cyan: '#74c7d6',
  white: '#d5d8e0',
  brightBlack: '#848893',
  brightRed: '#ffb0a8',
  brightGreen: '#8fe0bd',
  brightYellow: '#f2cf8a',
  brightBlue: '#afc1fe',
  brightMagenta: '#dcc0f5',
  brightCyan: '#9adce8',
  brightWhite: '#ffffff',
}

export function AgentPane({
  token,
  agent,
  visible,
  model,
  aiCut,
}: {
  token: string
  agent: string
  visible: boolean
  model: string | null
  aiCut: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const focus = useRef<() => void>(() => {})
  const restart = useRef<() => void>(() => {})
  const [link, setLink] = useState<Link>('connecting')

  useEffect(() => {
    const element = host.current
    if (!element) return
    const styles = getComputedStyle(element)
    const color = (name: string) => styles.getPropertyValue(name).trim()
    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: '"JetBrains Mono Variable", ui-monospace, Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.35,
      scrollback: 8000,
      rescaleOverlappingGlyphs: true,
      theme: {
        ...ansi,
        background: color('--cera-surface'),
        foreground: color('--cera-ink'),
        cursor: color('--cera-action-text'),
        selectionBackground: color('--cera-action-soft'),
      },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(element)
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    let closed = false
    const send = (message: unknown) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    }
    const size = () => {
      if (element.clientWidth > 0) send({ type: 'resize', cols: term.cols, rows: term.rows })
    }
    const connect = () => {
      setLink('connecting')
      const current = new WebSocket(codingApi.terminalUrl(token, window.location.origin, agent))
      socket = current
      current.onopen = () => {
        attempts = 0
        setLink('open')
        term.reset()
        size()
      }
      current.onmessage = (event) => term.write(typeof event.data === 'string' ? event.data : '')
      current.onclose = () => {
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
    const resized = term.onResize(size)
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) fit.fit()
    })
    void document.fonts.load('400 13px "JetBrains Mono Variable"').finally(() => {
      if (closed) return
      if (element.clientWidth > 0) fit.fit()
      observer.observe(element)
      connect()
      if (element.clientWidth > 0) term.focus()
    })
    focus.current = () => term.focus()
    restart.current = () => {
      send({ type: 'restart' })
      term.focus()
    }
    return () => {
      closed = true
      clearTimeout(retry)
      observer.disconnect()
      input.dispose()
      resized.dispose()
      socket?.close()
      term.dispose()
    }
  }, [token, agent])

  useEffect(() => {
    if (visible) focus.current()
  }, [visible])

  return (
    <div className="w-session" role="tabpanel" aria-label="Claude Code" hidden={!visible}>
      <header className="w-bar">
        <h2>Claude Code</h2>
        {model ? <span className="w-model">{model}</span> : null}
        <span className="w-state" role="status">
          <i className={linkDot[link]} />
          {linkText()[link]}
        </span>
        <div className="w-hints" aria-hidden="true">
          <span>
            <kbd className="w-kbd">!</kbd>terminal
          </span>
          <span>
            <kbd className="w-kbd">/</kbd>
            {say('comandos', 'commands')}
          </span>
          <span>
            <kbd className="w-kbd">esc</kbd>
            {say('interrompe', 'stops it')}
          </span>
        </div>
        <button
          type="button"
          className="e-btn e-btn-quiet"
          onClick={() => restart.current()}
          disabled={link !== 'open' || aiCut}
        >
          <ArrowClockwise size={14} weight="bold" /> {say('Nova sessão', 'New session')}
        </button>
      </header>
      {aiCut ? (
        <div className="w-band" role="status">
          <i className="e-dot risk" />
          <p>
            {say(
              'O time desligou a IA. O terminal e o editor continuam até o fim do tempo.',
              'The team turned the AI off. The terminal and the editor work until the time ends.',
            )}
          </p>
        </div>
      ) : null}
      <div className="w-term">
        <div ref={host} />
      </div>
    </div>
  )
}
