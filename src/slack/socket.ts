import { z } from 'zod'
import { callSlack } from './web-api.js'

export type SocketEnvelope = { type: string; payload: unknown }

type SocketLike = {
  send(data: string): void
  close(): void
  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
}

export type SocketModeDeps = {
  appToken: string
  onEnvelope: (envelope: SocketEnvelope) => Promise<void>
  fetch?: typeof fetch
  connect?: (url: string) => SocketLike
  retryMs?: number
}

const envelopeSchema = z
  .object({
    envelope_id: z.string().optional(),
    type: z.string(),
    payload: z.unknown().optional(),
  })
  .loose()

export function startSocketMode(deps: SocketModeDeps): () => void {
  const fetchFn = deps.fetch ?? fetch
  const connect = deps.connect ?? ((url: string) => new WebSocket(url) as unknown as SocketLike)
  const retryMs = deps.retryMs ?? 5_000
  let stopped = false
  let socket: SocketLike | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const retry = () => {
    socket = null
    if (stopped || timer) return
    timer = setTimeout(() => {
      timer = null
      void open()
    }, retryMs)
    timer.unref?.()
  }

  const open = async () => {
    if (stopped) return
    try {
      const opened = await callSlack(fetchFn, deps.appToken, 'apps.connections.open', new URLSearchParams())
      const url = z.string().startsWith('wss://').parse(opened.url)
      const current = connect(url)
      socket = current
      current.addEventListener('message', (event) => {
        const parsed = envelopeSchema.safeParse(JSON.parse(String(event.data)))
        if (!parsed.success) return
        const { envelope_id: envelopeId, type, payload } = parsed.data
        if (envelopeId) current.send(JSON.stringify({ envelope_id: envelopeId }))
        if (type === 'disconnect') {
          current.close()
          return
        }
        if (type === 'hello') return
        deps.onEnvelope({ type, payload }).catch((error: unknown) => {
          console.error('slack envelope failed', type, error instanceof Error ? error.message : error)
        })
      })
      current.addEventListener('close', () => {
        if (socket === current) retry()
      })
      current.addEventListener('error', () => current.close())
    } catch (error) {
      console.error('slack socket mode failed to connect', error instanceof Error ? error.message : error)
      retry()
    }
  }

  void open()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    socket?.close()
  }
}
