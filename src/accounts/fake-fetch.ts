export type Call = { url: string; init?: RequestInit }

export type Answer = unknown | { status: number; headers?: Record<string, string>; body?: unknown }

export function fakeFetch(answers: Record<string, Answer[]>) {
  const calls: Call[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const key = Object.keys(answers).find((prefix) => url.startsWith(prefix))
    const next = key ? answers[key]?.shift() : undefined
    if (next === undefined) return new Response('{}', { status: 404 })
    if (typeof next === 'object' && next !== null && 'status' in next) {
      const { status, headers, body } = next as {
        status: number
        headers?: Record<string, string>
        body?: unknown
      }
      return new Response(JSON.stringify(body ?? {}), { status, headers })
    }
    return Response.json(next)
  }) as typeof fetch
  return { fetcher, calls }
}

export const headerOf = (call: Call | undefined, name: string) => new Headers(call?.init?.headers).get(name)
