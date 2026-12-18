import type { EntryListener, ModelCall, ModelGateway, StreamCall } from './gateway.js'

export type FakeAnswer = unknown | ((call: ModelCall<unknown>) => unknown)

export type FakeGateway = ModelGateway & {
  calls: ModelCall<unknown>[]
  streams: StreamCall[]
  speak(feature: string, reply: string | ((call: StreamCall) => string)): void
  answer(feature: string, value: FakeAnswer): void
}

export function createFakeGateway(answers: Record<string, FakeAnswer> = {}): FakeGateway {
  const table = new Map<string, FakeAnswer>([
    ['conduct_screen', { suspect: true }],
    ...Object.entries(answers),
  ])
  const calls: ModelCall<unknown>[] = []
  const streams: StreamCall[] = []
  const replies = new Map<string, string | ((call: StreamCall) => string)>()
  return {
    calls,
    streams,
    speak(feature, reply) {
      replies.set(feature, reply)
    },
    async *stream(call) {
      streams.push(call)
      const reply = replies.get(call.feature)
      if (reply === undefined) throw new Error(`no fake reply for ${call.feature}`)
      const text = typeof reply === 'function' ? reply(call) : reply
      for (const word of text.split(/(?<= )/)) yield word
    },
    answer(feature, value) {
      table.set(feature, value)
    },
    async generate<T>(call: ModelCall<T>): Promise<T> {
      calls.push(call as ModelCall<unknown>)
      if (!table.has(call.feature)) throw new Error(`no fake answer for ${call.feature}`)
      const value = table.get(call.feature)
      const raw = typeof value === 'function' ? value(call) : value
      return call.schema.parse(raw)
    },
    async generateEntries<T>(call: ModelCall<T>, onEntry: EntryListener): Promise<T> {
      const output = await this.generate(call)
      for (const [key, value] of Object.entries(output as Record<string, unknown>)) {
        await Promise.resolve()
        onEntry(key, value)
      }
      return output
    },
  }
}
