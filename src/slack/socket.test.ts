import { describe, expect, it } from 'vitest'
import { type SocketEnvelope, startSocketMode } from './socket.js'

function fakeSocket() {
  const listeners = new Map<string, ((event: { data: unknown }) => void)[]>()
  const socket = {
    sent: [] as string[],
    closed: false,
    send(data: string) {
      socket.sent.push(data)
    },
    close() {
      socket.closed = true
      for (const listener of listeners.get('close') ?? []) listener({ data: null })
    },
    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    emit(data: unknown) {
      for (const listener of listeners.get('message') ?? []) listener({ data: JSON.stringify(data) })
    },
  }
  return socket
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

describe('slack socket mode', () => {
  it('acknowledges each envelope, hands events on and reconnects when Slack asks', async () => {
    const sockets: ReturnType<typeof fakeSocket>[] = []
    const opened: string[] = []
    const received: SocketEnvelope[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      opened.push(`${url} ${new Headers(init.headers).get('authorization')}`)
      return new Response(JSON.stringify({ ok: true, url: `wss://slack.example/${opened.length}` }))
    }) as unknown as typeof fetch
    const stop = startSocketMode({
      appToken: 'xapp-test',
      fetch: fetcher,
      retryMs: 1,
      connect: () => {
        const socket = fakeSocket()
        sockets.push(socket)
        return socket
      },
      onEnvelope: async (envelope) => {
        received.push(envelope)
      },
    })
    await tick()
    expect(opened).toEqual(['https://slack.com/api/apps.connections.open Bearer xapp-test'])
    sockets[0]?.emit({ type: 'hello' })
    sockets[0]?.emit({ envelope_id: 'e1', type: 'events_api', payload: { event: { type: 'message' } } })
    expect(sockets[0]?.sent).toEqual([JSON.stringify({ envelope_id: 'e1' })])
    expect(received).toEqual([{ type: 'events_api', payload: { event: { type: 'message' } } }])
    sockets[0]?.emit({ type: 'disconnect' })
    await tick()
    expect(sockets).toHaveLength(2)
    stop()
    expect(sockets[1]?.closed).toBe(true)
  })

  it('refuses a connection address that is not wss and tries again later', async () => {
    let calls = 0
    const fetcher = (async () => {
      calls++
      return new Response(JSON.stringify({ ok: true, url: 'http://insecure.example' }))
    }) as unknown as typeof fetch
    const stop = startSocketMode({
      appToken: 'xapp-test',
      fetch: fetcher,
      retryMs: 1,
      connect: () => {
        throw new Error('must not connect')
      },
      onEnvelope: async () => {},
    })
    for (let i = 0; i < 40 && calls < 2; i++) await tick(10)
    stop()
    expect(calls).toBeGreaterThan(1)
  })
})
