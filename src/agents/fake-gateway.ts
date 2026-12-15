import type { ModelCall, ModelGateway } from './gateway.js'

export type FakeAnswer = unknown | ((call: ModelCall<unknown>) => unknown)

export type FakeGateway = ModelGateway & {
  calls: ModelCall<unknown>[]
  answer(feature: string, value: FakeAnswer): void
}

export function createFakeGateway(answers: Record<string, FakeAnswer> = {}): FakeGateway {
  const table = new Map(Object.entries(answers))
  const calls: ModelCall<unknown>[] = []
  return {
    calls,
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
  }
}
