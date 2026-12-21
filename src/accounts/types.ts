export const readSystemIds = [
  'google',
  'github',
  'aws',
  'slack',
  'arvore',
  'metabase',
  'posthog',
  'glitchtip',
  'hubspot',
  'cloudflare',
  'crm',
  'polen',
  'propolis',
  'superautor',
] as const

export type ReadSystemId = (typeof readSystemIds)[number]

export type ExternalAccount = {
  id: string
  emails: string[]
  name: string | null
  login: string | null
  active: boolean
  photoUrl?: string | null
}

export type AccountReader = {
  systemId: ReadSystemId
  read(): Promise<ExternalAccount[]>
}

export type ReadState = 'off' | 'ok' | 'failed'

export type SystemReading = {
  systemId: ReadSystemId
  state: ReadState
  readAt: string | null
  failedAt: string | null
  accounts: ExternalAccount[] | null
}

export type ReaderError = Error & { status?: number }

export function readerError(system: ReadSystemId, step: string, status: number): ReaderError {
  const error: ReaderError = new Error(`${system} ${step} failed with status ${status}`)
  error.status = status
  return error
}
