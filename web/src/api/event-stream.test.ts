import { describe, expect, it } from 'vitest'
import { parseEvents, readEvents } from './event-stream.js'

describe('event stream', () => {
  it('splits finished events and keeps the unfinished tail', () => {
    expect(parseEvents('event: draft\ndata: {"a":1}\n\nevent: open')).toEqual({
      events: [{ event: 'draft', data: '{"a":1}' }],
      rest: 'event: open',
    })
  })

  it('reads events that arrive split across chunks', async () => {
    const parts = ['event: draft\nda', 'ta: {"field":"title"}\n\nevent: opening\ndata: {}\n', '\n']
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part))
        controller.close()
      },
    })
    const seen: string[] = []
    await readEvents(new Response(body), (event) => seen.push(`${event.event}:${event.data}`))
    expect(seen).toEqual(['draft:{"field":"title"}', 'opening:{}'])
  })
})
