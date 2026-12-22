import { spawn } from 'node:child_process'
import { timingSafeEqual } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { AGENT_CDP_PORT } from './chromium.mjs'
import { createLiveBrowser } from './live-browser.mjs'
import { OutsideError, resolveInside, SKIPPED_DIRS } from './paths.mjs'
import { createStaticServer } from './static-files.mjs'
import { AGENT_RECORDING_BYTES, parseControl, Recording, Replay, shellEnv } from './terminal.mjs'

const MAX_OUTPUT = 200_000
const MAX_FILE = 1_000_000
const MAX_RAW = 25_000_000
const MAX_BATCH = 20_000_000
const MAX_TREE = 3_000
const MAX_EXEC_MS = 15 * 60_000
const TAR_EXCLUDES = ['./.cache', './.npm']
const SNAPSHOT_EXCLUDES = [
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.next',
  '.cache',
  '.npm',
]
const MAX_SNAPSHOT = 32_000_000
const RECORDINGS = 'recordings'
const CDP_URL = `http://127.0.0.1:${AGENT_CDP_PORT}`
const MAIN = 'main'
const AGENT_KEY = /^agent-\d{1,3}$/
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const MCP_COMMANDS = new Set(['npx', 'uvx'])
const BROUGHT_MCP = 'brought-mcp.json'
const AGENT_HEADER = 'x-colmeia-agent'
const LAUNCH = 'claude\r'
const RESET = '\u001bc'
const QUIET_MS = 250
const LAUNCH_WAIT_MS = 2_500
const SHOT_TIMEOUT_MS = 5_000
const ECHO_MS = 1_000
const ENDED = 4001

function sameToken(expected, given) {
  if (typeof given !== 'string') return false
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

function tokenOf(req) {
  return req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
}

function send(res, status, body) {
  if (res.headersSent) return res.end()
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('body too large'), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(req, limit) {
  try {
    return JSON.parse((await readBody(req, limit)).toString('utf8'))
  } catch (error) {
    if (error.status) throw error
    throw Object.assign(new Error('invalid json'), { status: 400 })
  }
}

export function runCommand({ command, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-lc', command], {
      cwd,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let timedOut = false
    const collect = (chunk) => {
      if (output.length < MAX_OUTPUT) output += chunk.toString('utf8')
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const timer = setTimeout(() => {
      timedOut = true
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ exitCode: 127, output: String(error.message), timedOut: false })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ exitCode: timedOut ? 124 : (code ?? 1), output: output.slice(0, MAX_OUTPUT), timedOut })
    })
  })
}

async function walk(root) {
  const files = []
  const queue = ['']
  while (queue.length && files.length < MAX_TREE) {
    const dir = queue.shift()
    const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const relative = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) queue.push(relative)
      } else if (entry.isFile()) {
        const info = await stat(path.join(root, relative)).catch(() => null)
        if (info) files.push({ path: relative, size: info.size, mtime: Math.round(info.mtimeMs) })
        if (files.length >= MAX_TREE) break
      }
    }
  }
  return files
}

async function clearDir(root) {
  for (const entry of await readdir(root)) await rm(path.join(root, entry), { recursive: true, force: true })
}

const validMcpServer = (server) =>
  MCP_NAME.test(server?.name) &&
  (server.kind === 'relay' ||
    (MCP_COMMANDS.has(server.command) &&
      Array.isArray(server.args) &&
      server.args.every((arg) => typeof arg === 'string')))

const mcpConfig = ({ name, kind, transport, command, args }) =>
  kind === 'relay'
    ? {
        type: transport === 'sse' ? 'sse' : 'http',
        url: `${process.env.ANTHROPIC_BASE_URL}/mcp/${name}${transport === 'sse' ? '/sse' : ''}`,
        headers: { Authorization: `Bearer ${process.env.ANTHROPIC_AUTH_TOKEN}` },
      }
    : { type: 'stdio', command, args, env: {} }

async function installSetup(home, { skills = [], claudeMd = null, mcpServers = [] }) {
  const valid =
    Array.isArray(skills) &&
    Array.isArray(mcpServers) &&
    mcpServers.every(validMcpServer) &&
    (claudeMd === null || typeof claudeMd === 'string') &&
    skills.every(
      (skill) =>
        SKILL_NAME.test(skill?.name) &&
        Array.isArray(skill.files) &&
        skill.files.every((file) => typeof file?.content === 'string'),
    )
  if (!valid) throw Object.assign(new Error('setup'), { status: 400 })
  const base = path.join(home, '.claude')
  await mkdir(path.join(base, 'skills'), { recursive: true })
  for (const skill of skills) {
    const folder = path.join(base, 'skills', skill.name)
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder)
    for (const file of skill.files) {
      const target = await resolveInside(folder, file.path)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, file.content)
    }
  }
  if (claudeMd) await writeFile(path.join(base, 'CLAUDE.md'), claudeMd)
  const servers = Object.fromEntries(mcpServers.map((server) => [server.name, mcpConfig(server)]))
  await writeFile(path.join(base, BROUGHT_MCP), JSON.stringify(servers), { mode: 0o600 })
}

const isDirectory = async (target) => (await stat(target).catch(() => null))?.isDirectory() ?? false

const tarStep = (args) =>
  new Promise((resolve, reject) => {
    const tar = spawn('tar', args, { stdio: 'ignore' })
    tar.on('error', reject)
    tar.on('close', (code) => (code === 0 ? resolve() : reject(new Error('tar'))))
  })

async function sendSnapshot(res, { root, worktrees, tapes }) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'snapshot-'))
  try {
    await mkdir(path.join(temporary, RECORDINGS))
    for (const { agent, text } of tapes)
      if (text) await writeFile(path.join(temporary, RECORDINGS, `${agent}.cast`), text)
    const folders = [path.join(temporary, RECORDINGS), root]
    if (await isDirectory(worktrees)) folders.push(worktrees)
    const tar = spawn('tar', [
      '-czf',
      '-',
      ...SNAPSHOT_EXCLUDES.map((name) => `--exclude=${name}`),
      ...folders.flatMap((folder) => ['-C', path.dirname(folder), path.basename(folder)]),
    ])
    tar.stderr.resume()
    res.writeHead(200, { 'content-type': 'application/gzip', 'cache-control': 'no-store' })
    tar.stdout.pipe(res, { end: false })
    res.on('close', () => tar.kill('SIGKILL'))
    const code = await new Promise((resolve) => {
      tar.on('error', () => resolve(-1))
      tar.on('close', resolve)
    })
    if (code === 0 || code === 1) res.end()
    else res.destroy()
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

async function restoreSnapshot(body, { root, worktrees, terminals }) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'snapshot-'))
  try {
    const file = path.join(temporary, 'snapshot.tgz')
    await writeFile(file, body)
    const extract = (folder, name) => tarStep(['-xzf', file, '--no-same-owner', '-C', folder, name])
    await extract(temporary, RECORDINGS)
    await clearDir(root)
    await extract(path.dirname(root), path.basename(root))
    if (await isDirectory(worktrees)) await extract(path.dirname(worktrees), path.basename(worktrees))
    for (const name of await readdir(path.join(temporary, RECORDINGS)))
      await terminals.resume(
        name.replace(/\.cast$/, ''),
        await readFile(path.join(temporary, RECORDINGS, name), 'utf8'),
      )
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

function createTerminal({ root, env, loadPty, recording, quietMs = QUIET_MS }) {
  const replay = new Replay()
  const clients = new Set()
  const watching = new Set()
  let pty = null
  let launched = false
  let whenQuiet = null
  let lastInputAt = 0
  let lastOutputAt = null
  let size = { cols: 120, rows: 32 }
  const tellSize = (socket) => socket.send(Buffer.from(JSON.stringify({ type: 'size', ...size })))
  const ensure = async () => {
    if (pty) return pty
    const { spawn: spawnPty } = await loadPty()
    if (pty) return pty
    const shell = spawnPty('bash', ['-l'], {
      name: 'xterm-256color',
      cwd: root,
      env: shellEnv(env),
      ...size,
    })
    pty = shell
    recording.start(size)
    shell.onData((data) => {
      if (pty !== shell) return
      replay.push(data)
      recording.output(data)
      const at = Date.now()
      if (at - lastInputAt > ECHO_MS) lastOutputAt = at
      whenQuiet?.()
      for (const client of clients) client.send(data)
    })
    shell.onExit(() => {
      if (pty !== shell) return
      pty = null
      launched = false
      whenQuiet = null
      replay.push('\r\n[sessão do terminal encerrada]\r\n')
      for (const client of clients) client.close(1000, 'shell exited')
    })
    return pty
  }
  const launch = () => {
    if (launched || !pty) return
    launched = true
    const shell = pty
    const start = () => {
      clearTimeout(limit)
      clearTimeout(quiet)
      whenQuiet = null
      if (pty === shell) shell.write(LAUNCH)
    }
    const limit = setTimeout(start, LAUNCH_WAIT_MS)
    let quiet
    whenQuiet = () => {
      clearTimeout(quiet)
      quiet = setTimeout(start, quietMs)
    }
  }
  const restart = async () => {
    const old = pty
    pty = null
    launched = false
    whenQuiet = null
    old?.kill('SIGHUP')
    replay.clear()
    recording.output(RESET)
    for (const client of clients) client.send(RESET)
    await ensure()
    launch()
  }
  return {
    async attach(socket, { watch = false, launch: wanted = false } = {}) {
      await ensure()
      clients.add(socket)
      if (watch) {
        watching.add(socket)
        tellSize(socket)
      }
      const past = replay.text()
      if (past) socket.send(past)
      socket.on('message', (raw) => {
        if (watch) return
        const control = parseControl(raw)
        if (!control || !pty) return
        if (control.type === 'input') {
          lastInputAt = Date.now()
          pty.write(control.data)
        } else if (control.type === 'restart') void restart()
        else {
          lastInputAt = Date.now()
          size = { cols: control.cols, rows: control.rows }
          pty.resize(control.cols, control.rows)
          recording.resize(control.cols, control.rows)
          for (const watcher of watching) tellSize(watcher)
        }
      })
      socket.on('close', () => {
        clients.delete(socket)
        watching.delete(socket)
      })
      if (wanted && !watch) launch()
    },
    end() {
      const old = pty
      pty = null
      old?.kill('SIGHUP')
      for (const client of clients) client.close(ENDED, 'agent closed')
    },
    clients: () => clients.size,
    lastOutputAt: () => lastOutputAt,
    recording: () => recording.text(),
    resume(text) {
      recording.resume(text)
      recording.output(RESET)
    },
  }
}

function createTerminals({ root, worktrees, env, loadPty, recording, quietMs }) {
  const terminals = new Map()
  const open = (key, cwd, tape) => {
    const terminal = createTerminal({
      root: cwd,
      env: {
        ...env,
        COLMEIA_AGENT: key,
        ANTHROPIC_CUSTOM_HEADERS: `${AGENT_HEADER}: ${key}`,
      },
      loadPty,
      recording: tape,
      quietMs,
    })
    terminals.set(key, terminal)
    return terminal
  }
  open(MAIN, root, recording)
  const of = async (key) => {
    if (key === MAIN) return terminals.get(MAIN)
    if (!AGENT_KEY.test(key)) return null
    const cwd = path.join(worktrees, key)
    if (!(await isDirectory(cwd))) return null
    return terminals.get(key) ?? open(key, cwd, new Recording({ limit: AGENT_RECORDING_BYTES }))
  }
  return {
    of,
    async resume(key, text) {
      ;(await of(key))?.resume(text)
    },
    tapes: () => [...terminals].map(([agent, terminal]) => ({ agent, text: terminal.recording() })),
    known: (key) => terminals.get(key) ?? null,
    list: () => [...terminals].map(([agent, terminal]) => ({ agent, lastOutputAt: terminal.lastOutputAt() })),
    clients: () => [...terminals.values()].reduce((total, terminal) => total + terminal.clients(), 0),
  }
}

function proxyPreview(req, res, port, rest) {
  const upstream = http.request(
    {
      host: '127.0.0.1',
      port,
      method: req.method,
      path: rest,
      headers: { ...req.headers, host: `localhost:${port}` },
    },
    (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      reply.pipe(res)
    },
  )
  upstream.on('error', () => send(res, 502, { error: 'preview_unreachable' }))
  req.pipe(upstream)
}

export function previewTarget(url, agentPort) {
  const match = /^\/preview\/(\d{2,5})(\/.*)?$/.exec(url)
  if (!match) return null
  const port = Number(match[1])
  if (port < 1024 || port > 65535 || port === agentPort) return null
  return { port, rest: match[2] ?? '/' }
}

export async function browserShot(cdpUrl = CDP_URL) {
  const signal = AbortSignal.timeout(SHOT_TIMEOUT_MS)
  const targets = await fetch(`${cdpUrl}/json/list`, { signal })
    .then((res) => (res.ok ? res.json() : []))
    .catch(() => null)
  const page = Array.isArray(targets)
    ? targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    : null
  if (!page) return null
  const data = await new Promise((resolve, reject) => {
    const socket = new WebSocket(page.webSocketDebuggerUrl)
    const timer = setTimeout(() => {
      socket.close()
      reject(new Error('screenshot timeout'))
    }, SHOT_TIMEOUT_MS)
    socket.addEventListener('open', () =>
      socket.send(
        JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'jpeg', quality: 60 } }),
      ),
    )
    socket.addEventListener('message', (event) => {
      const reply = JSON.parse(String(event.data))
      if (reply.id !== 1) return
      clearTimeout(timer)
      socket.close()
      if (reply.result?.data) resolve(reply.result.data)
      else reject(new Error('screenshot failed'))
    })
    socket.addEventListener('error', () => {
      clearTimeout(timer)
      reject(new Error('screenshot failed'))
    })
  })
  return { url: String(page.url ?? ''), title: String(page.title ?? ''), image: data }
}

export function createAgent({
  token,
  root,
  worktrees = '/agents',
  env = process.env,
  home = env.HOME,
  port = 7681,
  loadPty = () => import('node-pty'),
  screenshot = () => browserShot(),
  recording = new Recording(),
  liveBrowser = createLiveBrowser,
  quietMs,
}) {
  if (!token || token.length < 24) throw new Error('AGENT_TOKEN must have at least 24 characters')
  const terminals = createTerminals({ root, worktrees, env, loadPty, recording, quietMs })
  const files = createStaticServer(root)
  files.listen(0, '127.0.0.1')
  const browser = liveBrowser({ agentPort: port, filesPort: () => files.address()?.port ?? 0 })
  let sockets = null

  const routes = async (req, res, url) => {
    const preview = previewTarget(url.pathname, port)
    if (preview) return proxyPreview(req, res, preview.port, `${preview.rest}${url.search}`)
    const route = `${req.method} ${url.pathname}`
    if (route === 'GET /health') return send(res, 200, { ok: true, terminals: terminals.clients() })
    if (route === 'POST /exec') {
      const body = await readJson(req, 100_000)
      if (typeof body.command !== 'string' || !body.command) return send(res, 400, { error: 'command' })
      const timeoutMs = Math.min(Math.max(Number(body.timeoutMs) || 60_000, 1_000), MAX_EXEC_MS)
      const cwd = body.cwd ? await resolveInside(root, body.cwd) : root
      return send(res, 200, await runCommand({ command: body.command, cwd, env: shellEnv(env), timeoutMs }))
    }
    const agent = url.searchParams.get('agent') ?? MAIN
    if (route === 'GET /terminals') return send(res, 200, { terminals: terminals.list() })
    if (route === 'DELETE /terminal') {
      if (agent === MAIN) return send(res, 400, { error: 'agent' })
      terminals.known(agent)?.end()
      return send(res, 200, { ok: true })
    }
    if (route === 'GET /recording') {
      const terminal = terminals.known(agent)
      if (!terminal) return send(res, 404, { error: 'not_found' })
      res.writeHead(200, { 'content-type': 'application/x-asciicast', 'cache-control': 'no-store' })
      return res.end(terminal.recording())
    }
    if (route === 'GET /files') return send(res, 200, { files: await walk(root) })
    if (route === 'GET /browser') {
      const shot = await screenshot().catch(() => null)
      return shot ? send(res, 200, shot) : send(res, 404, { error: 'no_browser' })
    }
    if (route === 'GET /file') {
      const target = await resolveInside(root, url.searchParams.get('path'))
      const info = await stat(target).catch(() => null)
      if (!info?.isFile()) return send(res, 404, { error: 'not_found' })
      const meta = { 'x-file-size': info.size, 'x-file-mtime': Math.round(info.mtimeMs) }
      if (info.size > (url.searchParams.get('raw') === '1' ? MAX_RAW : MAX_FILE)) {
        res.writeHead(413, { ...meta, 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: 'too_large' }))
      }
      res.writeHead(200, {
        ...meta,
        'content-type': 'application/octet-stream',
        'cache-control': 'no-store',
      })
      return res.end(await readFile(target))
    }
    if (route === 'PUT /file') {
      const target = await resolveInside(root, url.searchParams.get('path'))
      const content = await readBody(req, MAX_FILE)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, content)
      return send(res, 200, { ok: true })
    }
    if (route === 'POST /files') {
      const body = await readJson(req, MAX_BATCH)
      if (!Array.isArray(body.files)) return send(res, 400, { error: 'files' })
      const targets = []
      for (const file of body.files) {
        if (typeof file?.content !== 'string') return send(res, 400, { error: 'content' })
        targets.push({
          target: await resolveInside(root, file.path),
          content: Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8'),
        })
      }
      if (body.clear === true) await clearDir(root)
      for (const { target, content } of targets) {
        await mkdir(path.dirname(target), { recursive: true })
        await writeFile(target, content)
      }
      return send(res, 200, { written: targets.length })
    }
    if (route === 'PUT /setup') {
      await installSetup(home, await readJson(req, MAX_BATCH))
      return send(res, 200, { ok: true })
    }
    if (route === 'GET /snapshot') return sendSnapshot(res, { root, worktrees, tapes: terminals.tapes() })
    if (route === 'PUT /snapshot') {
      await restoreSnapshot(await readBody(req, MAX_SNAPSHOT), { root, worktrees, terminals })
      return send(res, 200, { ok: true })
    }
    if (route === 'GET /workspace') {
      res.writeHead(200, { 'content-type': 'application/gzip', 'cache-control': 'no-store' })
      const tar = spawn('tar', ['-czf', '-', ...TAR_EXCLUDES.map((e) => `--exclude=${e}`), '-C', root, '.'])
      tar.stdout.pipe(res)
      tar.on('error', () => res.destroy())
      req.on('close', () => tar.kill('SIGKILL'))
      return
    }
    if (route === 'PUT /workspace') {
      if (url.searchParams.get('clear') === '1') await clearDir(root)
      const tar = spawn('tar', ['-xzf', '-', '--no-same-owner', '--no-same-permissions', '-C', root])
      let errors = ''
      tar.stderr.on('data', (chunk) => {
        errors += chunk.toString('utf8')
      })
      req.pipe(tar.stdin)
      const code = await new Promise((resolve) => tar.on('close', resolve))
      return send(
        res,
        code === 0 ? 200 : 400,
        code === 0 ? { ok: true } : { error: 'tar', detail: errors.slice(0, 2000) },
      )
    }
    return send(res, 404, { error: 'not_found' })
  }

  const server = http.createServer(async (req, res) => {
    if (!sameToken(token, tokenOf(req))) return send(res, 401, { error: 'unauthorized' })
    const url = new URL(req.url ?? '/', 'http://agent')
    try {
      await routes(req, res, url)
    } catch (error) {
      if (error instanceof OutsideError) return send(res, 400, { error: 'path' })
      send(res, error.status ?? 500, { error: error.status ? error.message : 'internal' })
    }
  })

  server.on('upgrade', async (req, socket, head) => {
    if (!sameToken(token, tokenOf(req))) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n')
    const url = new URL(req.url ?? '/', 'http://agent')
    const preview = previewTarget(url.pathname, port)
    if (preview) {
      const upstream = net.connect(preview.port, '127.0.0.1', () => {
        const lines = [`${req.method} ${preview.rest}${url.search} HTTP/1.1`]
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
          const name = req.rawHeaders[i]
          if (name.toLowerCase() !== 'authorization') lines.push(`${name}: ${req.rawHeaders[i + 1]}`)
        }
        upstream.write(`${lines.join('\r\n')}\r\n\r\n`)
        if (head.length) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      upstream.on('error', () => socket.destroy())
      socket.on('error', () => upstream.destroy())
      return
    }
    if (!['/terminal', '/browser/live'].includes(url.pathname))
      return socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    sockets ??= import('ws').then(
      ({ WebSocketServer }) => new WebSocketServer({ noServer: true, maxPayload: 1_000_000 }),
    )
    const wss = await sockets
    const terminal = await terminals.of(url.searchParams.get('agent') ?? MAIN)
    if (!terminal) return socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
    const watch = url.searchParams.get('mode') === 'watch'
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (url.pathname === '/browser/live') return browser.attach(ws, { watch })
      const launch = url.searchParams.get('mode') === 'launch'
      terminal.attach(ws, { watch, launch }).catch(() => ws.close(1011, 'terminal unavailable'))
    })
  })
  server.on('close', () => {
    browser.close()
    files.close()
  })

  return server
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.AGENT_PORT || 7681)
  const server = createAgent({
    token: process.env.AGENT_TOKEN,
    root: process.env.AGENT_ROOT || '/workspace',
    worktrees: process.env.AGENT_WORKTREES || '/agents',
    port,
  })
  server.listen(port, '0.0.0.0', () =>
    console.log(JSON.stringify({ event: 'sandbox agent listening', port })),
  )
}
