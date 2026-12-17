import { describe, expect, it } from 'vitest'
import { PontoTelClient, PontoTelError } from './client.js'
import { fakePontoTel } from './fake-pontotel.js'

const baseUrl = 'https://provider.example/pontotel/api/v4/'

const punch = (id: number, at: string) => ({ id, empregado: { id: 7 }, dataHora: at, deletado: false })

describe('PontoTel client', () => {
  it('logs in once and reads every page of punches', async () => {
    const punches = Array.from({ length: 5 }, (_, i) => punch(i + 1, `2026-12-08T0${i}:00:00-03:00`))
    const fake = fakePontoTel({ marcacoes: punches })
    const client = new PontoTelClient({
      baseUrl,
      email: 'u',
      password: 'p',
      fetch: fake.fetch,
      pageSize: 2,
    })
    const result = await client.listPunches({
      from: '2026-12-08T00:00:00-03:00',
      to: '2026-12-08T23:59:59-03:00',
    })
    expect(result.map((p) => p.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(result[0]?.empregado.id).toBe('7')
    expect(fake.logins()).toBe(1)
    expect(fake.calls.filter((c) => c.path === '/marcacoes/').map((c) => c.query.get('pagina'))).toEqual([
      '0',
      '1',
      '2',
    ])
  })

  it('sends the provider filter syntax for the date range and the change cursor', async () => {
    const fake = fakePontoTel({ marcacoes: [] })
    const client = new PontoTelClient({ baseUrl, email: 'u', password: 'p', fetch: fake.fetch })
    await client.listPunches({
      from: '2026-12-01T00:00:00-03:00',
      to: '2026-12-31T23:59:59-03:00',
      modifiedSince: '2026-12-10T00:00:00Z',
    })
    const call = fake.calls.find((c) => c.path === '/marcacoes/')
    expect(call?.query.getAll('dataHora')).toEqual([
      'maior-igual.2026-12-01T00:00:00-03:00',
      'menor-igual.2026-12-31T23:59:59-03:00',
    ])
    expect(call?.query.get('ultimaModificacaoEm')).toBe('maior-igual.2026-12-10T00:00:00Z')
  })

  it('never sends anything but GET, except the login', async () => {
    const fake = fakePontoTel({
      empregados: [{ id: 7, nome: 'Pessoa Teste', email: 'pessoa@example.com' }],
      marcacoes: [punch(1, '2026-12-08T09:00:00-03:00')],
      afastamentos: [{ id: 3, empregado: { id: 7 }, inicio: '2026-12-01', fim: null, motivo: 'saúde' }],
    })
    const client = new PontoTelClient({ baseUrl, email: 'u', password: 'p', fetch: fake.fetch })
    await client.listEmployees()
    await client.listPunches({ from: '2026-12-01T00:00:00Z', to: '2026-12-31T00:00:00Z' })
    await client.listLeaves('2025-01-01')
    const writes = fake.calls.filter((c) => c.method !== 'GET')
    expect(writes).toEqual([expect.objectContaining({ method: 'POST', path: '/login/' })])
  })

  it('sends email and senha to the login, the only body the provider accepts', async () => {
    const fake = fakePontoTel({ empregados: [] })
    const bodies: unknown[] = []
    const fetch: typeof globalThis.fetch = (input, init) => {
      if (init?.method === 'POST') bodies.push(JSON.parse(String(init.body)))
      return fake.fetch(input, init)
    }
    const client = new PontoTelClient({ baseUrl, email: 'reader@example.com', password: 'p', fetch })
    await client.listEmployees()
    expect(bodies).toEqual([{ email: 'reader@example.com', senha: 'p' }])
    const oldBody = await fake.fetch(`${baseUrl}login/`, {
      method: 'POST',
      body: JSON.stringify({ username: 'reader@example.com', password: 'p' }),
    })
    expect(oldBody.status).toBe(422)
    expect(fake.logins()).toBe(1)
  })

  it('logs in again when the token expires', async () => {
    let now = 0
    const fake = fakePontoTel({ empregados: [] })
    const client = new PontoTelClient({
      baseUrl,
      email: 'u',
      password: 'p',
      fetch: fake.fetch,
      now: () => now,
    })
    await client.listEmployees()
    now += 3_600_000
    await client.listEmployees()
    expect(fake.logins()).toBe(2)
  })

  it('retries once with a new token when the provider answers 401', async () => {
    const fake = fakePontoTel({ empregados: [] }, { expireFirstToken: true })
    const client = new PontoTelClient({ baseUrl, email: 'u', password: 'p', fetch: fake.fetch })
    await expect(client.listEmployees()).resolves.toEqual([])
    expect(fake.logins()).toBe(2)
  })

  it('reports the status without the response body', async () => {
    const fake = fakePontoTel({})
    const client = new PontoTelClient({ baseUrl, email: 'u', password: 'p', fetch: fake.fetch })
    const error = await client.listEmployees().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PontoTelError)
    expect((error as PontoTelError).message).toBe('PontoTel answered 404 for /empregados/')
  })
})
