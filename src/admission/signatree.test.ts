import { describe, expect, it } from 'vitest'
import { createSignatree, loadSignatreeConfig, SignatreeError } from './signatree.js'

const config = {
  baseUrl: 'https://sign.example.com',
  apiKey: 'test-key',
  access: { clientId: 'access-id', clientSecret: 'access-secret' },
  templates: { clt: 'template-clt' },
  areaId: 'area-people',
  companySigners: { Leitura: 'leal@example.com', Escrita: 'thiago@example.com' },
  witnesses: [],
}

type Call = { url: string; init: RequestInit }

const fakeFetch = (responses: Response[]) => {
  const calls: Call[] = []
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const next = responses.shift()
    if (!next) throw new Error('no response left')
    return next
  }) as typeof fetch
  return { calls, fetcher }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('loadSignatreeConfig', () => {
  it('is off without the address or the key', () => {
    expect(loadSignatreeConfig({})).toBeUndefined()
    expect(loadSignatreeConfig({ SIGNATREE_BASE_URL: 'https://sign.example.com' })).toBeUndefined()
  })

  it('reads the templates per contract and the access token', () => {
    expect(
      loadSignatreeConfig({
        SIGNATREE_BASE_URL: 'https://sign.example.com/',
        SIGNATREE_API_KEY: 'key',
        SIGNATREE_ACCESS_CLIENT_ID: 'id',
        SIGNATREE_ACCESS_CLIENT_SECRET: 'secret',
        SIGNATREE_TEMPLATE_CLT: 'tpl-clt',
        SIGNATREE_TEMPLATE_INTERNSHIP: 'tpl-intern',
        SIGNATREE_AREA_ID: 'area-people',
        SIGNATREE_COMPANY_SIGNER_ARVORE: ' Leal@Example.com ',
        SIGNATREE_COMPANY_SIGNER_SUPERAUTOR: 'thiago@example.com',
        SIGNATREE_WITNESSES: 'luana@example.com, morales@example.com,',
      }),
    ).toEqual({
      baseUrl: 'https://sign.example.com',
      apiKey: 'key',
      access: { clientId: 'id', clientSecret: 'secret' },
      templates: { clt: 'tpl-clt', internship: 'tpl-intern' },
      areaId: 'area-people',
      companySigners: { Leitura: 'leal@example.com', Escrita: 'thiago@example.com' },
      witnesses: ['luana@example.com', 'morales@example.com'],
    })
  })

  it('refuses plain http and half of the access token', () => {
    expect(() =>
      loadSignatreeConfig({ SIGNATREE_BASE_URL: 'http://sign.example.com', SIGNATREE_API_KEY: 'key' }),
    ).toThrow('https')
    expect(() =>
      loadSignatreeConfig({
        SIGNATREE_BASE_URL: 'https://sign.example.com',
        SIGNATREE_API_KEY: 'key',
        SIGNATREE_ACCESS_CLIENT_ID: 'id',
      }),
    ).toThrow('together')
  })
})

describe('createSignatree', () => {
  it('creates an envelope in the area, with a role per recipient, and sends it', async () => {
    const { calls, fetcher } = fakeFetch([
      json({ envelope_id: 'env-1', state: 'draft' }, 201),
      json({ envelope_id: 'env-1', state: 'sent' }),
    ])
    const client = createSignatree(config, fetcher)
    const created = await client.create(
      {
        title: 'Contrato',
        templateId: 'template-clt',
        areaId: 'area-people',
        variables: { employee_name: 'Ana', salary: 750000 },
        recipients: [
          {
            name: 'Ana',
            email: 'ana@example.org',
            role: 'signer',
            templateRole: 'employee',
            routingOrder: 1,
          },
          {
            name: 'Thiago',
            email: 'thiago@example.com',
            role: 'signer',
            templateRole: 'company',
            routingOrder: 2,
          },
        ],
        externalReference: 'admission:1',
      },
      'admission:1:create',
    )
    const sent = await client.send(created.id, 'admission:1:send')
    expect(sent).toEqual({ id: 'env-1', state: 'sent', completedAt: null })
    expect(calls.map((call) => call.url)).toEqual([
      'https://sign.example.com/v1/envelopes',
      'https://sign.example.com/v1/envelopes/env-1/send',
    ])
    const headers = calls[0]?.init.headers as Record<string, string>
    expect(headers).toMatchObject({
      authorization: 'Bearer test-key',
      'idempotency-key': 'admission:1:create',
      'cf-access-client-id': 'access-id',
      'cf-access-client-secret': 'access-secret',
      'content-type': 'application/json',
    })
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      title: 'Contrato',
      template_id: 'template-clt',
      variables: { employee_name: 'Ana', salary: 750000 },
      recipients: [
        {
          name: 'Ana',
          email: 'ana@example.org',
          role: 'signer',
          routing_order: 1,
          template_role: 'employee',
        },
        {
          name: 'Thiago',
          email: 'thiago@example.com',
          role: 'signer',
          routing_order: 2,
          template_role: 'company',
        },
      ],
      external_reference: 'admission:1',
      area_id: 'area-people',
    })
    expect(client.panelUrl('env-1')).toBe('https://sign.example.com/documentos/env-1')
    expect(calls[0]?.init.redirect).toBe('manual')
  })

  it('reads the state of an envelope', async () => {
    const { calls, fetcher } = fakeFetch([
      json({ envelope_id: 'env 2', state: 'completed', completed_at: '2027-01-20T15:00:00Z' }),
    ])
    expect(await createSignatree({ ...config, access: null }, fetcher).get('env 2')).toEqual({
      id: 'env 2',
      state: 'completed',
      completedAt: '2027-01-20T15:00:00Z',
    })
    expect(calls[0]?.url).toBe('https://sign.example.com/v1/envelopes/env%202')
    expect(calls[0]?.init.headers).not.toHaveProperty('cf-access-client-id')
  })

  it('fails with the step and the status, never with the body', async () => {
    const { fetcher } = fakeFetch([new Response('salary 7500 rejected', { status: 422 })])
    const failure = await createSignatree(config, fetcher)
      .send('env-1', 'key')
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SignatreeError)
    expect(failure).toMatchObject({ step: 'send', status: 422 })
    expect(String((failure as Error).message)).not.toContain('7500')
  })
})
