import { z } from 'zod'

const loginBodySchema = z.object({ email: z.string().min(1), senha: z.string().min(1) })

type Call = { method: string; path: string; query: URLSearchParams }

export type FakePontoTelData = {
  empregados?: unknown[]
  marcacoes?: unknown[]
  afastamentos?: unknown[]
}

export function fakePontoTel(data: FakePontoTelData, options: { expireFirstToken?: boolean } = {}) {
  const calls: Call[] = []
  let logins = 0
  let expireNext = options.expireFirstToken ?? false
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    const path = url.pathname.replace(/^\/pontotel\/api\/v4/, '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, query: url.searchParams })
    if (method === 'POST' && path === '/login/') {
      const credentials = loginBodySchema.safeParse(JSON.parse(String(init?.body ?? '{}')))
      if (!credentials.success) {
        const detail = credentials.error.issues.map((issue) => ({
          type: 'missing',
          loc: ['body', ...issue.path],
          msg: 'Field required',
        }))
        return Response.json({ detail }, { status: 422 })
      }
      logins++
      return Response.json({ access_token: `token-${logins}` })
    }
    if (method !== 'GET') return new Response(null, { status: 405 })
    if (expireNext) {
      expireNext = false
      return new Response(null, { status: 401 })
    }
    const resource = path.replaceAll('/', '') as keyof FakePontoTelData
    const items = data[resource]
    if (!items) return new Response(null, { status: 404 })
    const page = Number(url.searchParams.get('pagina') ?? 0)
    const size = Number(url.searchParams.get('por-pagina') ?? 10)
    const slice = items.slice(page * size, page * size + size)
    return Response.json({
      itens: slice,
      total: items.length,
      pagina: page,
      por_pagina: size,
      ordenacao: [],
      filtros: [],
    })
  }
  return { fetch: fetch as typeof globalThis.fetch, calls, logins: () => logins }
}
