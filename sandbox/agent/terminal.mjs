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

  text() {
    return this.chunks.join('')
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
  if (message?.type === 'resize') {
    const cols = Math.trunc(Number(message.cols))
    const rows = Math.trunc(Number(message.rows))
    if (cols >= 2 && cols <= 500 && rows >= 2 && rows <= 200) return { type: 'resize', cols, rows }
  }
  return null
}

export function shellEnv(env) {
  const next = { ...env, TERM: 'xterm-256color', HOME: env.HOME || '/home/candidate' }
  for (const key of Object.keys(next)) {
    if (key.startsWith('AGENT_') || key.startsWith('ECS_') || key.startsWith('AWS_')) delete next[key]
  }
  return next
}
