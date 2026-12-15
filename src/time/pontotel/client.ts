import type { z } from 'zod'
import {
  employeeSchema,
  leaveSchema,
  loginResponseSchema,
  type ProviderEmployee,
  type ProviderLeave,
  type ProviderPunch,
  pageSchema,
  punchSchema,
} from './schemas.js'

export type PontoTelClientOptions = {
  baseUrl: string
  username: string
  password: string
  fetch?: typeof fetch
  now?: () => number
  pageSize?: number
}

export type PunchQuery = { from: string; to: string; modifiedSince?: string }

export class PontoTelError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`PontoTel answered ${status} for ${path}`)
  }
}

type Filter = [field: string, operator: 'igual' | 'maior-igual' | 'menor-igual', value: string]

const loginPath = '/login/'
const tokenLifetimeSeconds = 3600
const tokenMarginMs = 60_000

export class PontoTelClient {
  private token: { value: string; expiresAt: number } | undefined
  private readonly fetch: typeof fetch
  private readonly now: () => number
  private readonly pageSize: number
  private readonly baseUrl: string

  constructor(private readonly options: PontoTelClientOptions) {
    this.fetch = options.fetch ?? globalThis.fetch
    this.now = options.now ?? Date.now
    this.pageSize = options.pageSize ?? 500
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
  }

  listEmployees(): Promise<ProviderEmployee[]> {
    return this.listAll('/empregados/', [['deletado', 'igual', 'false']], employeeSchema)
  }

  listPunches(query: PunchQuery): Promise<ProviderPunch[]> {
    const filters: Filter[] = [
      ['dataHora', 'maior-igual', query.from],
      ['dataHora', 'menor-igual', query.to],
    ]
    if (query.modifiedSince) filters.push(['ultimaModificacaoEm', 'maior-igual', query.modifiedSince])
    return this.listAll('/marcacoes/', filters, punchSchema)
  }

  listLeaves(startedFrom: string): Promise<ProviderLeave[]> {
    const filters: Filter[] = [
      ['inicio', 'maior-igual', startedFrom],
      ['deletado', 'igual', 'false'],
    ]
    return this.listAll('/afastamentos/', filters, leaveSchema)
  }

  private async listAll<T extends z.ZodType>(
    path: string,
    filters: Filter[],
    item: T,
  ): Promise<z.infer<T>[]> {
    const schema = pageSchema(item)
    const collected: z.infer<T>[] = []
    for (let page = 0; ; page++) {
      const query = new URLSearchParams()
      for (const [field, operator, value] of filters) query.append(field, `${operator}.${value}`)
      query.set('pagina', String(page))
      query.set('por-pagina', String(this.pageSize))
      query.append('ordenacao', 'id')
      const body = schema.parse(await this.get(path, query))
      collected.push(...body.itens)
      if (body.itens.length === 0 || collected.length >= body.total) return collected
    }
  }

  private async get(path: string, query: URLSearchParams, retried = false): Promise<unknown> {
    const token = await this.accessToken()
    const response = await this.fetch(`${this.baseUrl}${path}?${query}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    })
    if (response.status === 401 && !retried) {
      this.token = undefined
      return this.get(path, query, true)
    }
    if (!response.ok) throw new PontoTelError(response.status, path)
    return response.json()
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now()) return this.token.value
    const response = await this.fetch(`${this.baseUrl}${loginPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username: this.options.username, password: this.options.password }),
    })
    if (!response.ok) throw new PontoTelError(response.status, loginPath)
    const body = loginResponseSchema.parse(await response.json())
    const lifetimeMs = (body.expires_in ?? tokenLifetimeSeconds) * 1000
    this.token = { value: body.access_token, expiresAt: this.now() + lifetimeMs - tokenMarginMs }
    return body.access_token
  }
}
