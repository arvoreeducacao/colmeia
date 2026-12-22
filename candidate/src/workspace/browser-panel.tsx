import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  Browser,
  CaretDown,
  Eye,
  FileHtml,
  Globe,
  Plug,
} from '@phosphor-icons/react'
import { type FormEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { codingApi } from '../api.js'
import { say } from '../i18n.js'
import { type Address, displayUrl, formatAddress, parseAddress } from './address.js'
import { buttonOf, keyMessage, modifiersOf, pointIn } from './browser-input.js'
import { Empty } from './panels.js'

type Frame = { image: string; width: number; height: number }
type Page = {
  address: Address | null
  url: string | null
  title: string
  canBack: boolean
  canForward: boolean
}
type Status = {
  ports: number[]
  agent: { address: Address | null; url: string; title: string; active: boolean } | null
}
type Dialog = { kind: 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message: string }
type Source = 'own' | 'agent'
type ServerMessage =
  | ({ type: 'frame' } & Frame)
  | ({ type: 'page' } & Page)
  | ({ type: 'status' } & Status)
  | ({ type: 'dialog' } & Dialog)
  | { type: 'refused' | 'unavailable' }
  | { type: 'unreachable'; address: Address }

export type BrowserRequest = { address: Address; nonce: number }

const blank: Page = { address: null, url: null, title: '', canBack: false, canForward: false }
const MOVE_MS = 40
const badAddress = () =>
  say(
    'Digite uma porta ou um caminho do projeto, como 3000 ou index.html.',
    'Type a port or a project path, like 3000 or index.html.',
  )

export function BrowserPanel({
  token,
  visible,
  request,
  htmlFiles,
}: {
  token: string
  visible: boolean
  request: BrowserRequest | null
  htmlFiles: readonly string[]
}) {
  const [frames, setFrames] = useState<Record<Source, Frame | null>>({ own: null, agent: null })
  const [page, setPage] = useState<Page>(blank)
  const [status, setStatus] = useState<Status>({ ports: [], agent: null })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [answer, setAnswer] = useState('')
  const [source, setSource] = useState<Source>('own')
  const [typed, setTyped] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [linked, setLinked] = useState(false)
  const socket = useRef<WebSocket | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const keys = useRef<HTMLTextAreaElement>(null)
  const addressBar = useRef<HTMLInputElement>(null)
  const viewing = useRef<Source>('own')
  const moved = useRef(0)
  const handled = useRef(0)
  const opened = useRef(false)
  const followed = useRef(false)

  const send = useCallback((message: unknown) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message))
  }, [])

  const watch = useCallback(
    (next: Source) => {
      viewing.current = next
      setSource(next)
      send({ type: 'view', source: next })
    },
    [send],
  )

  const resize = useCallback(() => {
    const box = stage.current
    if (box && box.clientWidth > 0 && viewing.current === 'own')
      send({ type: 'size', width: box.clientWidth, height: box.clientHeight })
  }, [send])

  const open = useCallback(
    (address: Address) => {
      opened.current = true
      if (viewing.current !== 'own') watch('own')
      setNotice(null)
      setTyped(null)
      setMenu(false)
      setPage((before) => ({ ...before, address }))
      resize()
      send({ type: 'open', ...address })
      void codingApi.event(token, { kind: 'browse', address: formatAddress(address) }).catch(() => undefined)
    },
    [send, watch, resize, token],
  )

  useEffect(() => {
    let closed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      const current = new WebSocket(codingApi.browserUrl(token, window.location.origin))
      socket.current = current
      current.onopen = () => {
        setLinked(true)
        if (viewing.current === 'agent') send({ type: 'view', source: 'agent' })
        resize()
      }
      current.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage
        if (message.type === 'frame') setFrames((all) => ({ ...all, [viewing.current]: message }))
        else if (message.type === 'page') {
          if (viewing.current === 'own') setPage(message)
        } else if (message.type === 'status') setStatus(message)
        else if (message.type === 'dialog') {
          setAnswer('')
          setDialog(message)
        } else if (message.type === 'refused') setNotice(badAddress())
        else if (message.type === 'unreachable')
          setNotice(
            say(
              `Nada respondeu em ${formatAddress(message.address)}. Confira se o servidor está rodando.`,
              `Nothing answered at ${formatAddress(message.address)}. Check that the server is running.`,
            ),
          )
        else
          setNotice(
            say(
              'O navegador não abriu. Tente de novo em alguns segundos.',
              'The browser did not open. Try again in a few seconds.',
            ),
          )
      }
      current.onclose = () => {
        setLinked(false)
        if (!closed) retry = setTimeout(connect, 2_000)
      }
    }
    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      socket.current?.close()
    }
  }, [token, send, resize])

  useEffect(() => {
    if (!stage.current || !visible) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(resize, 150)
    })
    observer.observe(stage.current)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [visible, resize])

  useEffect(() => {
    if (!request || !linked || request.nonce === handled.current) return
    handled.current = request.nonce
    open(request.address)
  }, [request, linked, open])

  const firstPort = status.ports[0]
  useEffect(() => {
    if (page.url) opened.current = true
    if (!visible || !linked || opened.current || firstPort === undefined) return
    open({ port: firstPort, path: '/' })
  }, [visible, linked, firstPort, page.url, open])

  const { agent } = status
  const agentUrl = agent?.url
  useEffect(() => {
    if (!agentUrl || followed.current || opened.current) return
    followed.current = true
    watch('agent')
  }, [agentUrl, watch])
  useEffect(() => {
    if (source === 'agent' && !agent) watch('own')
  }, [source, agent, watch])

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const at = place(event)
      if (at)
        send({
          type: 'mouse',
          event: 'mouseWheel',
          ...at,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          modifiers: modifiersOf(event),
        })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  })

  const frame = frames[source]
  const own = source === 'own'
  const started = own ? page.url !== null : true
  const place = (event: { clientX: number; clientY: number }) => {
    if (!own || !frame || !stage.current) return null
    return pointIn({ x: event.clientX, y: event.clientY }, stage.current.getBoundingClientRect(), frame)
  }
  const mouse = (event: PointerEvent, kind: 'mousePressed' | 'mouseReleased' | 'mouseMoved') => {
    const at = place(event)
    if (!at) return
    if (kind === 'mouseMoved') {
      const now = Date.now()
      if (now - moved.current < MOVE_MS) return
      moved.current = now
    }
    send({
      type: 'mouse',
      event: kind,
      ...at,
      button: kind === 'mouseMoved' ? (event.buttons & 1 ? 'left' : 'none') : buttonOf(event.button),
      buttons: event.buttons,
      clickCount: kind === 'mouseMoved' ? 0 : Math.max(1, clicks(event)),
      modifiers: modifiersOf(event),
    })
  }
  const sendTyped = (field: HTMLTextAreaElement) => {
    if (field.value) send({ type: 'text', text: field.value })
    field.value = ''
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const address = parseAddress(typed ?? shown, page.address?.port ?? null)
    if (address) open(address)
    else setNotice(badAddress())
  }
  const reply = (accept: boolean) => {
    send({ type: 'dialog', accept, text: answer })
    setDialog(null)
    keys.current?.focus()
  }
  const shown = own
    ? page.address
      ? formatAddress(page.address)
      : (page.url ?? '')
    : displayUrl(agent?.url ?? '')
  const choices = [
    ...status.ports.map((port) => ({ label: `localhost:${port}`, address: { port, path: '/' } })),
    ...htmlFiles.slice(0, 8).map((path) => ({ label: path, address: { port: 0, path: `/${path}` } })),
  ]
  const options = choices.map((choice) => (
    <button key={choice.label} type="button" className="e-btn" onClick={() => open(choice.address)}>
      {choice.address.port ? <Globe size={14} weight="bold" /> : <FileHtml size={14} weight="bold" />}
      <code>{choice.label}</code>
    </button>
  ))

  return (
    <div className="w-pane">
      <form className="w-path" onSubmit={submit}>
        <button
          type="button"
          className="w-icon"
          onClick={() => send({ type: 'back' })}
          disabled={!own || !page.canBack}
          aria-label={say('Voltar', 'Back')}
          title={say('Voltar', 'Back')}
        >
          <ArrowLeft size={16} weight="bold" />
        </button>
        <button
          type="button"
          className="w-icon"
          onClick={() => send({ type: 'forward' })}
          disabled={!own || !page.canForward}
          aria-label={say('Avançar', 'Forward')}
          title={say('Avançar', 'Forward')}
        >
          <ArrowRight size={16} weight="bold" />
        </button>
        <button
          type="button"
          className="w-icon"
          onClick={() => send({ type: 'reload' })}
          disabled={!own || !page.url}
          aria-label={say('Recarregar', 'Reload')}
          title={say('Recarregar', 'Reload')}
        >
          <ArrowClockwise size={16} weight="bold" />
        </button>
        <div className="w-address">
          <Globe size={14} weight="bold" aria-hidden="true" />
          <input
            ref={addressBar}
            value={typed ?? shown}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => setTyped(null)}
            placeholder="localhost:3000"
            aria-label={say('Endereço', 'Address')}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <button
          type="button"
          className="e-btn e-btn-quiet"
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          aria-label={say(
            `Endereços abertos: ${status.ports.length}`,
            `Open addresses: ${status.ports.length}`,
          )}
          title={say('Endereços abertos', 'Open addresses')}
        >
          <Plug size={14} weight="bold" />
          {status.ports.length}
          <CaretDown size={12} weight="bold" />
        </button>
      </form>
      {menu ? (
        <div className="w-band w-options">
          {options.length ? options : <p>{say('Nenhum servidor rodando.', 'No server running.')}</p>}
        </div>
      ) : null}
      {agent ? (
        <div className="w-band">
          <i className={agent.active ? 'e-dot agent' : 'e-dot'} />
          <p>
            {agent.active ? say('O Claude está em', 'Claude is on') : say('O Claude abriu', 'Claude opened')}{' '}
            <code className="w-model">{displayUrl(agent.url)}</code>
          </p>
          {own ? (
            <button type="button" className="e-btn" onClick={() => watch('agent')}>
              <Eye size={14} weight="bold" /> {say('Assistir', 'Watch')}
            </button>
          ) : (
            <button
              type="button"
              className="e-btn"
              onClick={() => (agent.address && !page.url ? open(agent.address) : watch('own'))}
            >
              {say('Voltar à minha página', 'Back to my page')}
            </button>
          )}
        </div>
      ) : null}
      {notice ? (
        <div className="w-band" role="alert">
          <i className="e-dot warn" />
          <p>{notice}</p>
        </div>
      ) : null}
      <div
        ref={stage}
        role="application"
        aria-label={say('Navegador do ambiente', 'Environment browser')}
        className="w-stage"
        onPointerDown={(event) => {
          if (dialog) return
          event.preventDefault()
          keys.current?.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          mouse(event, 'mousePressed')
        }}
        onPointerUp={(event) => mouse(event, 'mouseReleased')}
        onPointerMove={(event) => mouse(event, 'mouseMoved')}
        onContextMenu={(event) => event.preventDefault()}
      >
        {started && frame ? (
          <img
            src={`data:image/jpeg;base64,${frame.image}`}
            alt={
              own
                ? page.title || say('Página aberta', 'Open page')
                : say('Tela do Claude: ', 'Claude’s screen: ') +
                  (agent?.title || displayUrl(agent?.url ?? ''))
            }
            draggable={false}
          />
        ) : null}
        {started ? null : (
          <Empty icon={Browser} title={say('Nenhuma página aberta', 'No page open')}>
            <p>
              {say(
                'Suba o servidor do projeto ou abra um arquivo HTML.',
                'Start the project server or open an HTML file.',
              )}
            </p>
            <div className="w-options">{options}</div>
          </Empty>
        )}
        {own && started ? (
          <textarea
            ref={keys}
            aria-label={say(
              'Teclado da página. F6 volta para o endereço.',
              'Page keyboard. F6 goes back to the address.',
            )}
            autoComplete="off"
            spellCheck={false}
            onKeyDown={(event) => {
              if (event.key === 'F6') {
                event.preventDefault()
                addressBar.current?.focus()
                return
              }
              const native = event.nativeEvent
              if (native.isComposing || native.key === 'Dead' || native.key === 'Process') return
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') return
              event.preventDefault()
              send(keyMessage(native, 'down'))
            }}
            onKeyUp={(event) => {
              if (!event.nativeEvent.isComposing) send(keyMessage(event.nativeEvent, 'up'))
            }}
            onInput={(event) => {
              if (!(event.nativeEvent as InputEvent).isComposing) sendTyped(event.currentTarget)
            }}
            onCompositionEnd={(event) => sendTyped(event.currentTarget)}
            onPaste={(event) => {
              event.preventDefault()
              send({ type: 'text', text: event.clipboardData.getData('text') })
            }}
          />
        ) : null}
        {dialog ? (
          <div
            className="w-ask"
            role="alertdialog"
            aria-label={say('Mensagem da página', 'Message from the page')}
          >
            <p>
              {dialog.kind === 'beforeunload'
                ? say('Sair desta página?', 'Leave this page?')
                : dialog.message}
            </p>
            {dialog.kind === 'prompt' ? (
              <input
                className="e-input"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                aria-label={say('Resposta', 'Answer')}
              />
            ) : null}
            <div className="w-options">
              {dialog.kind === 'alert' ? null : (
                <button type="button" className="e-btn" onClick={() => reply(false)}>
                  {say('Cancelar', 'Cancel')}
                </button>
              )}
              <button type="button" className="e-btn e-btn-primary" onClick={() => reply(true)}>
                OK
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

let lastClick = { at: 0, x: 0, y: 0, count: 0 }

function clicks(event: PointerEvent): number {
  if (event.type !== 'pointerdown') return lastClick.count
  const near = Math.abs(event.clientX - lastClick.x) < 5 && Math.abs(event.clientY - lastClick.y) < 5
  const again = near && event.timeStamp - lastClick.at < 500
  lastClick = {
    at: event.timeStamp,
    x: event.clientX,
    y: event.clientY,
    count: again ? Math.min(3, lastClick.count + 1) : 1,
  }
  return lastClick.count
}
