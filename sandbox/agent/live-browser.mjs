import { readFile } from 'node:fs/promises'
import { addressOf, listeningPorts, targetUrl } from './address.mjs'
import { AGENT_CDP_PORT, CANDIDATE_CDP_PORT, ensureChromium } from './chromium.mjs'

const STATUS_MS = 2_000
const MAX_BUFFERED = 2_000_000
const MOUSE_TYPES = new Set(['mousePressed', 'mouseReleased', 'mouseMoved', 'mouseWheel'])
const MOUSE_BUTTONS = new Set(['none', 'left', 'middle', 'right'])
const KEY_TYPES = new Set(['keyDown', 'keyUp', 'rawKeyDown'])

const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)))

export function parseCommand(raw) {
  let message
  try {
    message = JSON.parse(String(raw))
  } catch {
    return null
  }
  switch (message?.type) {
    case 'open':
      return { type: 'open', address: { port: Number(message.port), path: String(message.path ?? '/') } }
    case 'back':
    case 'forward':
    case 'reload':
      return { type: message.type }
    case 'view':
      return message.source === 'agent' || message.source === 'own'
        ? { type: 'view', source: message.source }
        : null
    case 'size':
      return {
        type: 'size',
        width: clamp(message.width, 280, 2_000),
        height: clamp(message.height, 200, 2_000),
      }
    case 'mouse':
      if (!MOUSE_TYPES.has(message.event)) return null
      return {
        type: 'mouse',
        params: {
          type: message.event,
          x: clamp(message.x, 0, 4_000),
          y: clamp(message.y, 0, 4_000),
          button: MOUSE_BUTTONS.has(message.button) ? message.button : 'none',
          buttons: clamp(message.buttons, 0, 7),
          clickCount: clamp(message.clickCount, 0, 3),
          modifiers: clamp(message.modifiers, 0, 15),
          ...(message.event === 'mouseWheel'
            ? {
                deltaX: clamp(message.deltaX, -5_000, 5_000),
                deltaY: clamp(message.deltaY, -5_000, 5_000),
              }
            : {}),
        },
      }
    case 'key': {
      if (!KEY_TYPES.has(message.event)) return null
      const text = typeof message.text === 'string' ? message.text.slice(0, 8) : ''
      return {
        type: 'key',
        params: {
          type: message.event,
          key: String(message.key ?? '').slice(0, 40),
          code: String(message.code ?? '').slice(0, 40),
          windowsVirtualKeyCode: clamp(message.keyCode, 0, 255),
          modifiers: clamp(message.modifiers, 0, 15),
          ...(text ? { text } : {}),
        },
      }
    }
    case 'text':
      return typeof message.text === 'string' && message.text.length <= 100_000
        ? { type: 'text', text: message.text }
        : null
    case 'dialog':
      return {
        type: 'dialog',
        accept: message.accept === true,
        text: String(message.text ?? '').slice(0, 2_000),
      }
    default:
      return null
  }
}

export function pickPage(targets) {
  if (!Array.isArray(targets)) return null
  return (
    targets.find(
      (target) =>
        target?.type === 'page' &&
        typeof target.webSocketDebuggerUrl === 'string' &&
        /^(https?|file):/.test(String(target.url)),
    ) ?? null
  )
}

const listTargets = (cdpUrl) =>
  fetch(`${cdpUrl}/json/list`, { signal: AbortSignal.timeout(3_000) })
    .then((res) => (res.ok ? res.json() : []))
    .catch(() => [])

function connectPage(url, { onFrame, onPage, onDialog, onClose }) {
  const socket = new WebSocket(url)
  const waiting = new Map()
  let next = 1
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      if (socket.readyState !== WebSocket.OPEN) return resolve(null)
      const id = next++
      waiting.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
  const report = async () => {
    const history = await send('Page.getNavigationHistory')
    const entry = history?.entries?.[history.currentIndex]
    if (!entry) return
    onPage({
      url: entry.url,
      title: String(entry.title ?? '').slice(0, 300),
      canBack: history.currentIndex > 1,
      canForward: history.currentIndex < history.entries.length - 1,
    })
  }
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    if (message.id) {
      waiting.get(message.id)?.(message.result ?? null)
      waiting.delete(message.id)
      return
    }
    const { method, params } = message
    if (method === 'Page.screencastFrame') {
      onFrame({
        image: params.data,
        width: params.metadata.deviceWidth,
        height: params.metadata.deviceHeight,
      })
      void send('Page.screencastFrameAck', { sessionId: params.sessionId })
    } else if (method === 'Page.javascriptDialogOpening')
      onDialog({ kind: params.type, message: String(params.message).slice(0, 2_000) })
    else if (method === 'Page.windowOpen' && /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(params.url))
      void send('Page.navigate', { url: params.url })
    else if (
      method === 'Page.loadEventFired' ||
      method === 'Page.navigatedWithinDocument' ||
      (method === 'Page.frameNavigated' && !params.frame.parentId)
    )
      void report()
  })
  const closed = () => {
    for (const resolve of waiting.values()) resolve(null)
    waiting.clear()
    onClose()
  }
  socket.addEventListener('close', closed)
  socket.addEventListener('error', closed)
  return {
    opened: new Promise((resolve) => {
      socket.addEventListener('open', () => resolve(true))
      socket.addEventListener('close', () => resolve(false))
      socket.addEventListener('error', () => resolve(false))
    }),
    send,
    report,
    close: () => socket.close(),
  }
}

const readPorts = async () => {
  const tables = await Promise.all(
    ['/proc/net/tcp', '/proc/net/tcp6'].map((path) => readFile(path, 'utf8').catch(() => '')),
  )
  return tables.join('\n')
}

export function createLiveBrowser({
  agentPort,
  filesPort,
  chromium = ensureChromium,
  ports = readPorts,
  agentCdpUrl = `http://127.0.0.1:${AGENT_CDP_PORT}`,
  now = () => Date.now(),
}) {
  const clients = new Map()
  const pages = { own: null, agent: null }
  const last = { own: null, agent: null }
  const size = { width: 1280, height: 800 }
  const hidden = () => new Set([agentPort, filesPort(), AGENT_CDP_PORT, CANDIDATE_CDP_PORT])
  let agentPage = null
  let starting = null
  let timer = null

  const tell = (socket, message) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(message))
  }
  const broadcast = (source, message) => {
    for (const [socket, client] of clients) {
      if (client.source !== source) continue
      if (message.type === 'frame' && socket.bufferedAmount > MAX_BUFFERED) continue
      tell(socket, message)
    }
  }
  const viewed = (source) => [...clients.values()].some((client) => client.source === source)

  const attachPage = async (source, url) => {
    const page = connectPage(url, {
      onFrame: (frame) => {
        last[source] = { type: 'frame', ...frame }
        broadcast(source, last[source])
      },
      onPage: ({ url: address, ...rest }) =>
        broadcast(source, {
          type: 'page',
          address: addressOf(address, filesPort()),
          url: address === 'about:blank' ? null : address.slice(0, 2_000),
          ...rest,
        }),
      onDialog: (dialog) => {
        if (source === 'own') broadcast(source, { type: 'dialog', ...dialog })
      },
      onClose: () => {
        if (pages[source] === page) pages[source] = null
      },
    })
    pages[source] = page
    if (!(await page.opened)) return null
    await page.send('Page.enable')
    if (source === 'own')
      await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false })
    await page.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 1600, maxHeight: 1600 })
    return page
  }

  const own = async () => {
    if (pages.own) return pages.own
    starting ??= (async () => {
      const cdpUrl = await chromium(CANDIDATE_CDP_PORT)
      const target = (await listTargets(cdpUrl)).find((item) => item.type === 'page')
      return target ? attachPage('own', target.webSocketDebuggerUrl) : null
    })().finally(() => {
      starting = null
    })
    return starting
  }

  const refresh = async () => {
    const [target, table] = await Promise.all([listTargets(agentCdpUrl).then(pickPage), ports()])
    if (!target) {
      agentPage = null
      pages.agent?.close()
      last.agent = null
    } else if (agentPage?.url !== target.url || agentPage?.socket !== target.webSocketDebuggerUrl) {
      if (agentPage?.socket !== target.webSocketDebuggerUrl) {
        pages.agent?.close()
        pages.agent = null
        last.agent = null
      }
      agentPage = {
        socket: target.webSocketDebuggerUrl,
        url: target.url,
        title: String(target.title ?? '').slice(0, 300),
        changedAt: now(),
      }
    }
    if (agentPage && !pages.agent && viewed('agent')) await attachPage('agent', agentPage.socket)
    const status = {
      type: 'status',
      ports: listeningPorts(table, hidden()),
      agent: agentPage
        ? {
            address: addressOf(agentPage.url, filesPort()),
            url: agentPage.url.slice(0, 2_000),
            title: agentPage.title,
            active: now() - agentPage.changedAt < 30_000,
          }
        : null,
    }
    for (const socket of clients.keys()) tell(socket, status)
  }

  const run = async (socket, command) => {
    if (command.type === 'view') {
      clients.get(socket).source = command.source
      if (last[command.source]) tell(socket, last[command.source])
      if (command.source === 'agent') await refresh()
      return
    }
    if (clients.get(socket).watch || clients.get(socket).source !== 'own') return
    const page = await own()
    if (!page) return tell(socket, { type: 'unavailable' })
    if (command.type === 'open') {
      const url = targetUrl(command.address, { filesPort: filesPort(), hidden: hidden() })
      if (!url) return tell(socket, { type: 'refused' })
      const result = await page.send('Page.navigate', { url })
      if (result?.errorText) tell(socket, { type: 'unreachable', address: command.address })
    } else if (command.type === 'reload') await page.send('Page.reload')
    else if (command.type === 'back' || command.type === 'forward') {
      const history = await page.send('Page.getNavigationHistory')
      const step = command.type === 'back' ? -1 : 1
      const entry = history?.entries?.[history.currentIndex + step]
      if (entry && entry.url !== 'about:blank')
        await page.send('Page.navigateToHistoryEntry', { entryId: entry.id })
    } else if (command.type === 'size') {
      Object.assign(size, { width: command.width, height: command.height })
      await page.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false })
    } else if (command.type === 'mouse') await page.send('Input.dispatchMouseEvent', command.params)
    else if (command.type === 'key') await page.send('Input.dispatchKeyEvent', command.params)
    else if (command.type === 'text') await page.send('Input.insertText', { text: command.text })
    else if (command.type === 'dialog')
      await page.send('Page.handleJavaScriptDialog', { accept: command.accept, promptText: command.text })
  }

  return {
    attach(socket, { watch = false } = {}) {
      clients.set(socket, { source: 'own', watch })
      const guard = (work) => work.catch(() => tell(socket, { type: 'unavailable' }))
      socket.on('message', (raw) => {
        const command = parseCommand(raw)
        if (command) void guard(run(socket, command))
      })
      socket.on('close', () => {
        clients.delete(socket)
        if (clients.size) return
        clearInterval(timer)
        timer = null
      })
      if (last.own) tell(socket, last.own)
      void guard(own().then((page) => page?.report()))
      void guard(refresh())
      timer ??= setInterval(() => void refresh().catch(() => undefined), STATUS_MS)
    },
    close() {
      clearInterval(timer)
      timer = null
      pages.own?.close()
      pages.agent?.close()
    },
  }
}
