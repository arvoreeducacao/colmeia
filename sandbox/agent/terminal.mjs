export const REPLAY_BYTES = 200_000

export class Replay {
  constructor(limit = REPLAY_BYTES) {
    this.limit = limit
    this.chunks = []
    this.size = 0
  }

  push(text) {
    this.chunks.push(text)
    this.size += text.length
    while (this.size > this.limit && this.chunks.length > 1) {
      this.size -= this.chunks.shift().length
    }
    if (this.size > this.limit) {
      const only = this.chunks[0].slice(-this.limit)
      this.chunks = [only]
      this.size = only.length
    }
  }

  clear() {
    this.chunks = []
    this.size = 0
  }

  text() {
    return this.chunks.join('')
  }
}

export const RECORDING_BYTES = 8_000_000
export const AGENT_RECORDING_BYTES = 4_000_000

export class Recording {
  constructor({ limit = RECORDING_BYTES, now = () => Date.now() } = {}) {
    this.limit = limit
    this.now = now
    this.started = null
    this.header = null
    this.lines = []
    this.size = 0
    this.full = false
  }

  start(size) {
    if (this.started !== null) return
    this.started = this.now()
    this.header = JSON.stringify({
      version: 2,
      width: size.cols,
      height: size.rows,
      timestamp: Math.floor(this.started / 1000),
    })
  }

  add(kind, data) {
    if (this.started === null || this.full) return
    const elapsed = Math.round(this.now() - this.started) / 1000
    const line = JSON.stringify([elapsed, kind, data])
    if (this.size + line.length + 1 > this.limit) {
      this.full = true
      return
    }
    this.lines.push(line)
    this.size += line.length + 1
  }

  output(data) {
    this.add('o', data)
  }

  resume(text) {
    const [header, ...lines] = String(text).split('\n').filter(Boolean)
    const timestamp = Number(header && JSON.parse(header).timestamp)
    if (!Number.isFinite(timestamp)) return
    this.started = timestamp * 1000
    this.header = header
    this.lines = lines
    this.size = lines.reduce((total, line) => total + line.length + 1, 0)
  }

  resize(cols, rows) {
    this.add('r', `${cols}x${rows}`)
  }

  text() {
    return this.header ? `${[this.header, ...this.lines].join('\n')}\n` : ''
  }
}

export function parseControl(raw) {
  let message
  try {
    message = JSON.parse(String(raw))
  } catch {
    return null
  }
  if (message?.type === 'input' && typeof message.data === 'string')
    return { type: 'input', data: message.data }
  if (message?.type === 'restart') return { type: 'restart' }
  if (message?.type === 'resize') {
    const cols = Math.trunc(Number(message.cols))
    const rows = Math.trunc(Number(message.rows))
    if (cols >= 2 && cols <= 500 && rows >= 2 && rows <= 200) return { type: 'resize', cols, rows }
  }
  return null
}

export function shellEnv(env) {
  const next = { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', HOME: env.HOME || '/home/candidate' }
  for (const key of Object.keys(next)) {
    if (key.startsWith('AGENT_') || key.startsWith('ECS_') || key.startsWith('AWS_')) delete next[key]
  }
  return next
}
