import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket, { WebSocketServer } from 'ws'
import { cleanRelative, OutsideError, resolveInside } from './paths.mjs'
import { browserShot, createAgent, previewTarget } from './server.mjs'
import { parseControl, Recording, Replay, shellEnv } from './terminal.mjs'

const TOKEN = 'test-token-with-enough-length-0001'

function fakePty() {
  const spawned = []
  const loadPty = async () => ({
    spawn(command, args, options) {
      const events = new EventEmitter()
      const pty = {
        command,
        args,
        options,
        written: [],
        sizes: [],
        write(data) {
          this.written.push(data)
          events.emit('data', `echo:${data}`)
        },
        kill(signal) {
          this.killed = signal
        },
        resize(cols, rows) {
          this.sizes.push([cols, rows])
        },
        onData: (listener) => events.on('data', listener),
        onExit: (listener) => events.on('exit', listener),
        emit: (name, value) => events.emit(name, value),
      }
      spawned.push(pty)
      return pty
    },
  })
  return { spawned, loadPty }
}

describe('sandbox agent paths', () => {
  it('keeps relative paths inside the workspace', () => {
    expect(cleanRelative('src/index.ts')).toBe('src/index.ts')
    expect(cleanRelative('a/../b.txt')).toBe('b.txt')
    for (const bad of ['', '../x', '/etc/passwd', 'a/../../x', '.', 'x\0y']) {
      expect(() => cleanRelative(bad)).toThrow(OutsideError)
    }
  })

  it('refuses a symlink that leaves the workspace', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'agent-paths-'))
    const outside = await mkdtemp(path.join(os.tmpdir(), 'agent-outside-'))
    await symlink(outside, path.join(root, 'escape'))
    await expect(resolveInside(root, 'escape/secret.txt')).rejects.toThrow(OutsideError)
    await expect(resolveInside(root, 'new/file.txt')).resolves.toContain('new/file.txt')
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })
})

describe('sandbox agent terminal helpers', () => {
  it('keeps only the tail of the output for replay', () => {
    const replay = new Replay(10)
    replay.push('12345')
    replay.push('67890')
    replay.push('abc')
    expect(replay.text()).toBe('67890abc')
    replay.push('x'.repeat(30))
    expect(replay.text()).toBe('x'.repeat(10))
  })

  it('records the terminal as an asciicast until it reaches its size limit', () => {
    let clock = 1_000_000
    const recording = new Recording({ limit: 120, now: () => clock })
    recording.output('before start')
    recording.start({ cols: 80, rows: 24 })
    clock += 1500
    recording.output('ls\r\n')
    recording.resize(100, 30)
    clock += 500
    recording.output('x'.repeat(200))
    const [header, ...events] = recording.text().trim().split('\n')
    expect(JSON.parse(header)).toEqual({ version: 2, width: 80, height: 24, timestamp: 1000 })
    expect(events.map((line) => JSON.parse(line))).toEqual([
      [1.5, 'o', 'ls\r\n'],
      [1.5, 'r', '100x30'],
    ])
    expect(recording.full).toBe(true)
    expect(new Recording().text()).toBe('')
  })

  it('reads input and bounded resize messages only', () => {
    expect(parseControl('{"type":"input","data":"ls\\r"}')).toEqual({ type: 'input', data: 'ls\r' })
    expect(parseControl('{"type":"resize","cols":100,"rows":30}')).toEqual({
      type: 'resize',
      cols: 100,
      rows: 30,
    })
    expect(parseControl('{"type":"resize","cols":9999,"rows":30}')).toBeNull()
    expect(parseControl('not json')).toBeNull()
  })

  it('hides the agent token and cloud credentials from the shell', () => {
    const env = shellEnv({
      AGENT_TOKEN: 'x',
      AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: '/v2/credentials',
      ECS_CONTAINER_METADATA_URI: 'http://169.254.170.2',
      ANTHROPIC_BASE_URL: 'http://gateway.internal',
      PATH: '/usr/bin',
    })
    expect(env).toEqual({
      ANTHROPIC_BASE_URL: 'http://gateway.internal',
      PATH: '/usr/bin',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      HOME: '/home/candidate',
    })
  })

  it('only proxies previews to unprivileged ports other than its own', () => {
    expect(previewTarget('/preview/5173/assets/app.js', 7681)).toEqual({ port: 5173, rest: '/assets/app.js' })
    expect(previewTarget('/preview/3000', 7681)).toEqual({ port: 3000, rest: '/' })
    expect(previewTarget('/preview/7681/', 7681)).toBeNull()
    expect(previewTarget('/preview/22/', 7681)).toBeNull()
    expect(previewTarget('/files', 7681)).toBeNull()
  })
})

describe('sandbox agent server', () => {
  let root
  let worktrees
  let home
  let server
  let base
  let pty
  const shots = { next: undefined }
  const quietMs = 10

  const call = (pathname, init = {}) =>
    fetch(`${base}${pathname}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, ...init.headers } })

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'agent-root-'))
    worktrees = await mkdtemp(path.join(os.tmpdir(), 'agent-worktrees-'))
    home = await mkdtemp(path.join(os.tmpdir(), 'agent-home-'))
    pty = fakePty()
    shots.next = { url: 'http://localhost:3000/', title: 'Loja', image: 'aGk=' }
    server = createAgent({
      token: TOKEN,
      root,
      worktrees,
      home,
      env: { PATH: process.env.PATH, AGENT_TOKEN: TOKEN },
      loadPty: pty.loadPty,
      screenshot: async () => shots.next,
      quietMs,
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  afterEach(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
    await rm(worktrees, { recursive: true, force: true })
    await rm(home, { recursive: true, force: true })
  })

  it('takes the screenshot of the open page through the browser debugging port', async () => {
    const cdp = http.createServer((_req, res) => {
      const { port } = cdp.address()
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify([
          { type: 'service_worker', webSocketDebuggerUrl: 'ws://127.0.0.1:1/x' },
          {
            type: 'page',
            url: 'http://localhost:5173/',
            title: 'App',
            webSocketDebuggerUrl: `ws://127.0.0.1:${port}/page/1`,
          },
        ]),
      )
    })
    const wss = new WebSocketServer({ server: cdp })
    wss.on('connection', (ws) =>
      ws.on('message', (raw) => {
        const message = JSON.parse(String(raw))
        if (message.method === 'Page.captureScreenshot' && message.params.format === 'jpeg') {
          ws.send(JSON.stringify({ id: message.id, result: { data: 'anBn' } }))
        }
      }),
    )
    await new Promise((resolve) => cdp.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${cdp.address().port}`
    expect(await browserShot(url)).toEqual({ url: 'http://localhost:5173/', title: 'App', image: 'anBn' })
    wss.close()
    cdp.closeAllConnections()
    await new Promise((resolve) => cdp.close(resolve))
    expect(await browserShot(url)).toBeNull()
  })

  it('refuses a short token at start', () => {
    expect(() => createAgent({ token: 'short', root })).toThrow('AGENT_TOKEN')
  })

  it('answers nothing without the token', async () => {
    const res = await fetch(`${base}/health`)
    expect(res.status).toBe(401)
    const wrong = await fetch(`${base}/files`, { headers: { authorization: 'Bearer nope' } })
    expect(wrong.status).toBe(401)
  })

  it('writes a batch of files, lists the tree without dependency folders and reads a file back', async () => {
    const write = await call('/files', {
      method: 'POST',
      body: JSON.stringify({
        files: [
          { path: 'README.md', content: '# Desafio' },
          { path: 'src/sum.js', content: 'export const sum = (a, b) => a + b' },
          { path: 'node_modules/x/index.js', content: '' },
          { path: 'node_modules/x/logo.png', content: 'iVBORw==', encoding: 'base64' },
        ],
      }),
    })
    expect(await write.json()).toEqual({ written: 4 })
    const image = await call('/file?path=node_modules/x/logo.png')
    expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([137, 80, 78, 71])
    const tree = await (await call('/files')).json()
    expect(tree.files.map((f) => f.path)).toEqual(['README.md', 'src/sum.js'])
    const file = await call('/file?path=src/sum.js')
    expect(await file.text()).toBe('export const sum = (a, b) => a + b')
  })

  it('saves an edited file and refuses paths outside the workspace', async () => {
    const saved = await call('/file?path=notes/todo.txt', { method: 'PUT', body: 'fazer testes' })
    expect(saved.status).toBe(200)
    expect(await readFile(path.join(root, 'notes/todo.txt'), 'utf8')).toBe('fazer testes')
    const outside = await call('/file?path=../escape.txt', { method: 'PUT', body: 'x' })
    expect(outside.status).toBe(400)
    const missing = await call('/file?path=nope.txt')
    expect(missing.status).toBe(404)
  })

  it('installs skills and CLAUDE.md in the home folder, never outside a skill', async () => {
    const put = (setup) => call('/setup', { method: 'PUT', body: JSON.stringify(setup) })
    const skill = (name, ...paths) => ({ name, files: paths.map((file) => ({ path: file, content: file })) })
    const installed = await put({ skills: [skill('review', 'SKILL.md', 'refs/a.md')], claudeMd: '- plan' })
    expect(installed.status).toBe(200)
    const claude = path.join(home, '.claude')
    expect(await readFile(path.join(claude, 'skills/review/refs/a.md'), 'utf8')).toBe('refs/a.md')
    expect(await readFile(path.join(claude, 'CLAUDE.md'), 'utf8')).toBe('- plan')
    expect((await put({ skills: [skill('review', 'SKILL.md')] })).status).toBe(200)
    await expect(stat(path.join(claude, 'skills/review/refs'))).rejects.toThrow()
    expect((await put({ skills: [skill('../x', 'SKILL.md')] })).status).toBe(400)
    expect((await put({ skills: [skill('review', '../../settings.json')] })).status).toBe(400)
    expect((await put({ skills: 'all' })).status).toBe(400)
    const mcpServers = [{ name: 'docs', kind: 'package', command: 'npx', args: ['-y', 'docs-mcp'] }]
    expect((await put({ mcpServers })).status).toBe(200)
    expect(JSON.parse(await readFile(path.join(claude, 'brought-mcp.json'), 'utf8'))).toEqual({
      docs: { type: 'stdio', command: 'npx', args: ['-y', 'docs-mcp'], env: {} },
    })
    vi.stubEnv('ANTHROPIC_BASE_URL', 'http://app.internal/gateway')
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'session-pass')
    expect(
      (
        await put({
          mcpServers: [
            { name: 'away', kind: 'relay' },
            { name: 'old', kind: 'relay', transport: 'sse' },
          ],
        })
      ).status,
    ).toBe(200)
    vi.unstubAllEnvs()
    expect(JSON.parse(await readFile(path.join(claude, 'brought-mcp.json'), 'utf8'))).toEqual({
      away: {
        type: 'http',
        url: 'http://app.internal/gateway/mcp/away',
        headers: { Authorization: 'Bearer session-pass' },
      },
      old: {
        type: 'sse',
        url: 'http://app.internal/gateway/mcp/old/sse',
        headers: { Authorization: 'Bearer session-pass' },
      },
    })
    expect((await put({ mcpServers: [{ ...mcpServers[0], command: 'bash' }] })).status).toBe(400)
    expect((await put({ mcpServers: [{ ...mcpServers[0], name: '../x' }] })).status).toBe(400)
  })

  it('clears the workspace before a batch when asked', async () => {
    await writeFile(path.join(root, 'old.txt'), 'old')
    await call('/files', {
      method: 'POST',
      body: JSON.stringify({ clear: true, files: [{ path: 'new.txt', content: 'n' }] }),
    })
    const tree = await (await call('/files')).json()
    expect(tree.files.map((f) => f.path)).toEqual(['new.txt'])
  })

  it('runs a command with its exit code, output and a deadline, without the agent token', async () => {
    const ok = await (
      await call('/exec', {
        method: 'POST',
        body: JSON.stringify({ command: 'printenv AGENT_TOKEN || echo token=none; exit 3' }),
      })
    ).json()
    expect(ok).toEqual({ exitCode: 3, output: 'token=none\n', timedOut: false })
    const slow = await (
      await call('/exec', { method: 'POST', body: JSON.stringify({ command: 'sleep 5', timeoutMs: 1000 }) })
    ).json()
    expect(slow.exitCode).toBe(124)
    expect(slow.timedOut).toBe(true)
  })

  it('copies the workspace out and into another agent as a tarball', async () => {
    await writeFile(path.join(root, 'answer.txt'), '42')
    const tarball = Buffer.from(await (await call('/workspace')).arrayBuffer())
    await rm(path.join(root, 'answer.txt'))
    await writeFile(path.join(root, 'stale.txt'), 'x')
    const put = await call('/workspace?clear=1', { method: 'PUT', body: tarball })
    expect(put.status).toBe(200)
    const tree = await (await call('/files')).json()
    expect(tree.files.map((f) => f.path)).toEqual(['answer.txt'])
  })

  it('saves the project, the copies and the recordings, and brings them back in another environment', async () => {
    const other = await mkdtemp(path.join(os.tmpdir(), 'agent-other-'))
    const [from, to] = [path.join(other, 'a'), path.join(other, 'b')]
    for (const base of [from, to])
      for (const name of ['workspace', 'agents']) await mkdir(path.join(base, name), { recursive: true })
    await mkdir(path.join(from, 'workspace', 'node_modules', 'left'), { recursive: true })
    await mkdir(path.join(from, 'agents', 'agent-2'))
    await writeFile(path.join(from, 'workspace', 'answer.txt'), '42')
    await writeFile(path.join(from, 'workspace', 'node_modules', 'left', 'index.js'), 'x')
    await writeFile(path.join(from, 'agents', 'agent-2', 'copy.txt'), 'copy')
    await writeFile(path.join(to, 'workspace', 'stale.txt'), 'x')
    const recording = new Recording()
    recording.start({ cols: 80, rows: 24 })
    recording.output('before the stop')
    const listen = async (base, tape) => {
      const agent = createAgent({
        token: TOKEN,
        root: path.join(base, 'workspace'),
        worktrees: path.join(base, 'agents'),
        env: { HOME: base, PATH: process.env.PATH },
        recording: tape,
        loadPty: fakePty().loadPty,
      })
      await new Promise((resolve) => agent.listen(0, '127.0.0.1', resolve))
      const ask = (route, init) =>
        fetch(`http://127.0.0.1:${agent.address().port}${route}`, {
          ...init,
          headers: { authorization: `Bearer ${TOKEN}` },
        })
      return { agent, ask }
    }
    const source = await listen(from, recording)
    const target = await listen(to, new Recording())
    const snapshot = Buffer.from(await (await source.ask('/snapshot')).arrayBuffer())
    expect((await target.ask('/snapshot', { method: 'PUT', body: snapshot })).status).toBe(200)
    const tree = await (await target.ask('/files')).json()
    expect(tree.files.map((f) => f.path)).toEqual(['answer.txt'])
    expect(await readFile(path.join(to, 'agents', 'agent-2', 'copy.txt'), 'utf8')).toBe('copy')
    await expect(stat(path.join(to, 'workspace', 'node_modules'))).rejects.toThrow()
    expect(await (await target.ask('/recording')).text()).toContain('before the stop')
    expect((await target.ask('/snapshot', { method: 'PUT', body: 'broken' })).status).toBe(500)
    expect(await readFile(path.join(to, 'workspace', 'answer.txt'), 'utf8')).toBe('42')
    source.agent.close()
    target.agent.close()
    await rm(other, { recursive: true, force: true })
  })

  it('proxies a preview to the local port the candidate app listens on', async () => {
    const app = http.createServer((req, res) => res.end(`app saw ${req.url}`))
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
    const res = await call(`/preview/${app.address().port}/page?x=1`)
    expect(await res.text()).toBe('app saw /page?x=1')
    await new Promise((resolve) => app.close(resolve))
  })

  it('shares one shell between terminal connections and replays what was shown', async () => {
    const open = () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/terminal`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        })
        const received = []
        ws.on('message', (data) => received.push(String(data)))
        ws.on('open', () => resolve({ ws, received }))
        ws.on('error', reject)
      })
    const first = await open()
    first.ws.send(JSON.stringify({ type: 'input', data: 'ls\r' }))
    first.ws.send(JSON.stringify({ type: 'resize', cols: 90, rows: 20 }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(first.received.join('')).toBe('echo:ls\r')
    const second = await open()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(second.received.join('')).toBe('echo:ls\r')
    expect(pty.spawned).toHaveLength(1)
    expect(pty.spawned[0].options.cwd).toBe(root)
    expect(pty.spawned[0].options.env.AGENT_TOKEN).toBeUndefined()
    expect(pty.spawned[0].sizes).toEqual([[90, 20]])
    const recorded = await call('/recording')
    expect(recorded.headers.get('content-type')).toBe('application/x-asciicast')
    const lines = (await recorded.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines[0]).toMatchObject({ version: 2, width: 120, height: 32 })
    expect(lines.slice(1).map(([, kind, data]) => [kind, data])).toEqual([
      ['o', 'echo:ls\r'],
      ['r', '90x20'],
    ])
    first.ws.close()
    second.ws.close()
  })

  it('lets a watcher see the shared terminal without typing into it', async () => {
    const open = (query) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/terminal${query}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        })
        const received = []
        ws.on('message', (data) => received.push(String(data)))
        ws.on('open', () => resolve({ ws, received }))
        ws.on('error', reject)
      })
    const candidate = await open('')
    const watcher = await open('?mode=watch')
    watcher.ws.send(JSON.stringify({ type: 'input', data: 'rm -rf .\r' }))
    watcher.ws.send(JSON.stringify({ type: 'resize', cols: 40, rows: 10 }))
    candidate.ws.send(JSON.stringify({ type: 'input', data: 'pwd\r' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(pty.spawned[0].written).toEqual(['pwd\r'])
    expect(pty.spawned[0].sizes).toEqual([])
    candidate.ws.send(JSON.stringify({ type: 'resize', cols: 90, rows: 20 }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(watcher.received).toEqual([
      '{"type":"size","cols":120,"rows":32}',
      'echo:pwd\r',
      '{"type":"size","cols":90,"rows":20}',
    ])
    expect(candidate.received).toEqual(['echo:pwd\r'])
    candidate.ws.close()
    watcher.ws.close()
  })

  it('opens Claude Code once for the candidate, starts it again on request and after the shell dies', async () => {
    const open = (mode) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/terminal?mode=${mode}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        })
        ws.on('open', () => resolve(ws))
        ws.on('error', reject)
      })
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const watcher = await open('watch')
    await wait(30)
    const candidate = await open('launch')
    await wait(20)
    expect(pty.spawned[0].written).toEqual([])
    pty.spawned[0].emit('data', 'candidate $ ')
    await wait(40)
    expect(pty.spawned[0].written).toEqual(['claude\r'])
    const again = await open('launch')
    await wait(40)
    expect(pty.spawned[0].written).toEqual(['claude\r'])
    again.send(JSON.stringify({ type: 'restart' }))
    await wait(20)
    expect(pty.spawned[0].killed).toBe('SIGHUP')
    pty.spawned[0].emit('data', 'late output')
    pty.spawned[0].emit('exit', { exitCode: 0 })
    pty.spawned[1].emit('data', 'candidate $ ')
    await wait(40)
    expect(again.readyState).toBe(WebSocket.OPEN)
    expect(pty.spawned[0].written).toEqual(['claude\r'])
    expect(pty.spawned[1].written).toEqual(['claude\r'])
    pty.spawned[1].emit('exit', { exitCode: 0 })
    await wait(20)
    const back = await open('launch')
    await wait(20)
    pty.spawned[2].emit('data', 'candidate $ ')
    await wait(40)
    expect(pty.spawned[2].written).toEqual(['claude\r'])
    for (const ws of [watcher, candidate, again, back]) ws.close()
  })

  it('gives each agent its own terminal, folder, tag and recording', async () => {
    const open = (query) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/terminal${query}`, {
          headers: { authorization: `Bearer ${TOKEN}` },
        })
        const closed = new Promise((done) => ws.on('close', (code) => done(code)))
        ws.on('open', () => resolve({ ws, closed }))
        ws.on('unexpected-response', (_req, res) => resolve({ status: res.statusCode }))
        ws.on('error', reject)
      })
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    expect((await open('?agent=agent-2')).status).toBe(404)
    expect((await open('?agent=../root')).status).toBe(404)
    await mkdir(path.join(worktrees, 'agent-2'))
    const main = await open('')
    const second = await open('?agent=agent-2&mode=launch')
    await wait(20)
    const [first, other] = pty.spawned
    expect(first.options.env.ANTHROPIC_CUSTOM_HEADERS).toBe('x-colmeia-agent: main')
    expect(other.options.cwd).toBe(path.join(worktrees, 'agent-2'))
    expect(other.options.env.ANTHROPIC_CUSTOM_HEADERS).toBe('x-colmeia-agent: agent-2')
    other.emit('data', 'candidate $ ')
    await wait(40)
    expect(other.written).toEqual(['claude\r'])
    expect(first.written).toEqual([])
    const { terminals } = await (await call('/terminals')).json()
    expect(terminals).toEqual([
      { agent: 'main', lastOutputAt: null },
      { agent: 'agent-2', lastOutputAt: expect.any(Number) },
    ])
    expect((await call('/terminal?agent=main', { method: 'DELETE' })).status).toBe(400)
    expect((await call('/terminal?agent=agent-2', { method: 'DELETE' })).status).toBe(200)
    expect(await second.closed).toBe(4001)
    expect(other.killed).toBe('SIGHUP')
    expect(await (await call('/recording?agent=agent-2')).text()).toContain('claude')
    expect((await call('/recording?agent=agent-3')).status).toBe(404)
    expect(main.ws.readyState).toBe(WebSocket.OPEN)
    main.ws.close()
  })

  it('shows the page the sandbox browser is on, or says there is none', async () => {
    const shot = await call('/browser')
    expect(shot.status).toBe(200)
    expect(await shot.json()).toEqual({ url: 'http://localhost:3000/', title: 'Loja', image: 'aGk=' })
    shots.next = null
    expect((await call('/browser')).status).toBe(404)
  })

  it('refuses a terminal connection without the token', async () => {
    const status = await new Promise((resolve) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/terminal`)
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode))
      ws.on('error', () => resolve('error'))
    })
    expect(status).toBe(401)
  })
})
