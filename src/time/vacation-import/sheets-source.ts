import { createSign } from 'node:crypto'
import type { Cell, RawTab, VacationSource } from './source.js'

export type ServiceAccountKey = { client_email: string; private_key: string }

export type SheetsAccess = { key: ServiceAccountKey } | { token: () => Promise<string> }

export type SheetsSourceOptions = SheetsAccess & {
  spreadsheetId: string
  fetch?: typeof fetch
  now?: () => number
}

const tokenUrl = 'https://oauth2.googleapis.com/token'
const sheetsApi = 'https://sheets.googleapis.com/v4/spreadsheets'
export const SHEETS_READ_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly'

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function parseServiceAccountKey(json: string): ServiceAccountKey {
  let parsed: Partial<ServiceAccountKey>
  try {
    parsed = JSON.parse(json) as Partial<ServiceAccountKey>
  } catch {
    throw new Error('VACATION_SHEET_SERVICE_ACCOUNT_KEY is not valid JSON')
  }
  if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') {
    throw new Error('VACATION_SHEET_SERVICE_ACCOUNT_KEY is not a service account key')
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key }
}

const quoteTab = (name: string) => `'${name.replaceAll("'", "''")}'`

const toCell = (value: unknown): Cell =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null

function keyToken(key: ServiceAccountKey, fetcher: typeof fetch, now: () => number): () => Promise<string> {
  let cached: { token: string; expiresAt: number } | undefined

  return async () => {
    if (cached && cached.expiresAt > now() + 60_000) return cached.token
    const issuedAt = Math.floor(now() / 1000)
    const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({
      iss: key.client_email,
      scope: SHEETS_READ_SCOPE,
      aud: tokenUrl,
      iat: issuedAt,
      exp: issuedAt + 3600,
    })}`
    const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
    const response = await fetcher(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
    })
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
    if (!response.ok || !body.access_token)
      throw new Error(`google token failed with status ${response.status}`)
    cached = { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 }
    return body.access_token
  }
}

export function createSheetsVacationSource(options: SheetsSourceOptions): VacationSource {
  const fetcher = options.fetch ?? fetch
  const token = 'token' in options ? options.token : keyToken(options.key, fetcher, options.now ?? Date.now)

  const get = async <T>(url: URL, what: string, bearer: string): Promise<T> => {
    const response = await fetcher(url, { headers: { authorization: `Bearer ${bearer}` } })
    if (!response.ok) throw new Error(`google sheets ${what} failed with status ${response.status}`)
    return (await response.json()) as T
  }

  return {
    async read() {
      const bearer = await token()
      const base = `${sheetsApi}/${encodeURIComponent(options.spreadsheetId)}`
      const metadataUrl = new URL(base)
      metadataUrl.searchParams.set('fields', 'sheets.properties.title')
      const metadata = await get<{ sheets?: { properties?: { title?: string } }[] }>(
        metadataUrl,
        'metadata',
        bearer,
      )
      const names = (metadata.sheets ?? [])
        .map((sheet) => sheet.properties?.title)
        .filter((title): title is string => typeof title === 'string')
      if (names.length === 0) return []
      const valuesUrl = new URL(`${base}/values:batchGet`)
      for (const name of names) valuesUrl.searchParams.append('ranges', quoteTab(name))
      valuesUrl.searchParams.set('majorDimension', 'ROWS')
      valuesUrl.searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE')
      valuesUrl.searchParams.set('dateTimeRenderOption', 'SERIAL_NUMBER')
      const values = await get<{ valueRanges?: { values?: unknown[][] }[] }>(valuesUrl, 'values', bearer)
      return names.map(
        (name, index): RawTab => ({
          name,
          rows: (values.valueRanges?.[index]?.values ?? []).map((row) => row.map(toCell)),
        }),
      )
    },
  }
}
