import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createSheetsVacationSource, parseServiceAccountKey } from './sheets-source.js'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const key = {
  client_email: 'reader@example-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
}
const spreadsheetId = 'test-sheet-123'

type Call = { url: string; authorization: string | null; body: string | null }

function fakeGoogle(options: { valuesStatus?: number } = {}) {
  const calls: Call[] = []
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    calls.push({
      url,
      authorization: headers.get('authorization'),
      body: init?.body ? String(init.body) : null,
    })
    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'access-1', expires_in: 3600 })
    }
    if (url.includes('/values:batchGet')) {
      if (options.valuesStatus)
        return new Response('{"error":"secret detail"}', { status: options.valuesStatus })
      return Response.json({
        valueRanges: [
          {
            values: [
              ['Data', 'Nome'],
              [46380, 'Véspera de Natal'],
            ],
          },
          { values: [['x', true, { y: 1 }]] },
          {},
        ],
      })
    }
    return Response.json({
      sheets: [
        { properties: { title: 'Feriados' } },
        { properties: { title: "Dono's tab" } },
        { properties: { title: 'Vazia' } },
      ],
    })
  }
  return { calls, fetcher: fetcher as typeof fetch }
}

describe('google sheets source', () => {
  it('reads with a token of a keyless identity, asked once for each read', async () => {
    const google = fakeGoogle()
    let asked = 0
    const source = createSheetsVacationSource({
      spreadsheetId,
      fetch: google.fetcher,
      token: async () => `keyless-${++asked}`,
    })
    expect(await source.read()).toHaveLength(3)
    expect(google.calls.map((call) => call.authorization)).toEqual(['Bearer keyless-1', 'Bearer keyless-1'])
  })

  it('signs in as the service account with read-only scope and reads every tab unformatted', async () => {
    const google = fakeGoogle()
    const source = createSheetsVacationSource({
      spreadsheetId,
      key,
      fetch: google.fetcher,
      now: () => 1_800_000_000_000,
    })
    expect(await source.read()).toEqual([
      {
        name: 'Feriados',
        rows: [
          ['Data', 'Nome'],
          [46380, 'Véspera de Natal'],
        ],
      },
      { name: "Dono's tab", rows: [['x', true, null]] },
      { name: 'Vazia', rows: [] },
    ])

    const [tokenCall, metadataCall, valuesCall] = google.calls
    const assertion = new URLSearchParams(tokenCall?.body ?? '').get('assertion') ?? ''
    const [header, payload, signature] = assertion.split('.')
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString())
    expect(claims).toMatchObject({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    })
    expect(claims.sub).toBeUndefined()
    expect(
      createVerify('RSA-SHA256')
        .update(`${header}.${payload}`)
        .verify(publicKey, signature ?? '', 'base64url'),
    ).toBe(true)

    expect(metadataCall?.url).toBe(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    )
    expect(metadataCall?.authorization).toBe('Bearer access-1')
    const values = new URL(valuesCall?.url ?? '')
    expect(values.pathname).toBe(`/v4/spreadsheets/${spreadsheetId}/values:batchGet`)
    expect(values.searchParams.getAll('ranges')).toEqual(["'Feriados'", "'Dono''s tab'", "'Vazia'"])
    expect(values.searchParams.get('valueRenderOption')).toBe('UNFORMATTED_VALUE')
    expect(values.searchParams.get('dateTimeRenderOption')).toBe('SERIAL_NUMBER')
  })

  it('reuses the token until it is about to expire', async () => {
    const google = fakeGoogle()
    let now = 1_800_000_000_000
    const source = createSheetsVacationSource({ spreadsheetId, key, fetch: google.fetcher, now: () => now })
    await source.read()
    await source.read()
    now += 3_550_000
    await source.read()
    expect(google.calls.filter((call) => call.url.includes('oauth2')).length).toBe(2)
  })

  it('fails with the status only, never the answer body', async () => {
    const source = createSheetsVacationSource({
      spreadsheetId,
      key,
      fetch: fakeGoogle({ valuesStatus: 403 }).fetcher,
    })
    await expect(source.read()).rejects.toThrow('google sheets values failed with status 403')
    await expect(source.read()).rejects.not.toThrow(/secret/)
  })

  it('accepts only a service account key', () => {
    expect(parseServiceAccountKey(JSON.stringify(key))).toEqual(key)
    expect(() => parseServiceAccountKey('{')).toThrow('not valid JSON')
    expect(() => parseServiceAccountKey('{"client_email":"x"}')).toThrow('not a service account key')
  })
})
