const REPEAT_MS = 60_000
const MAX_KEPT = 500

export type RefusalKind = 'redirect' | 'too_large'
export type Refusal = { kind: RefusalKind; step: string; scope: string }
export type RefusalLog = (refusal: Refusal) => void

export function createRefusalLog(
  write: (line: string) => void = (line) => console.warn(line),
  now: () => number = Date.now,
): RefusalLog {
  const last = new Map<string, number>()
  return ({ kind, step, scope }) => {
    const key = `${kind} ${step} ${scope}`
    const at = now()
    const before = last.get(key)
    if (before !== undefined && at - before < REPEAT_MS) return
    last.delete(key)
    last.set(key, at)
    if (last.size > MAX_KEPT) last.delete(last.keys().next().value as string)
    write(JSON.stringify({ event: 'sandbox_answer_refused', kind, step, scope }))
  }
}

export const logRefusal = createRefusalLog()

export const isRedirect = (status: number) => status >= 300 && status < 400

export function refusalOfSocket(error: Error & { code?: string }): RefusalKind | null {
  if (error.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') return 'too_large'
  return /^Unexpected server response: 3\d\d$/.test(error.message) ? 'redirect' : null
}
