import { z } from 'zod'
import { fullName, getJson, httpsBase } from './http.js'
import type { AccountReader, ExternalAccount } from './types.js'

export const ARVORE_READ_TIMEOUT_MS = 90_000

export type ArvoreReaderConfig = { baseUrl: string; apiKey: string }

const answerSchema = z.object({
  admins: z.array(z.object({ userId: z.number(), email: z.string(), name: z.string().nullable() })),
})

export function arvoreConfigOf(env: NodeJS.ProcessEnv): ArvoreReaderConfig | null {
  const { ARVORE_API_URL, ARVORE_API_KEY } = env
  if (!ARVORE_API_URL || !ARVORE_API_KEY) return null
  return { baseUrl: httpsBase(ARVORE_API_URL, 'ARVORE_API_URL'), apiKey: ARVORE_API_KEY }
}

export function createArvoreReader(config: ArvoreReaderConfig, fetcher: typeof fetch = fetch): AccountReader {
  return {
    systemId: 'arvore',
    async read() {
      const { data } = await getJson({
        system: 'arvore',
        step: 'admins',
        url: `${config.baseUrl}/internal/colmeia/admins`,
        headers: { 'x-api-key': config.apiKey },
        schema: answerSchema,
        fetcher,
        timeoutMs: ARVORE_READ_TIMEOUT_MS,
      })
      return data.admins.map(
        (admin): ExternalAccount => ({
          id: String(admin.userId),
          emails: admin.email ? [admin.email] : [],
          name: fullName(admin.name),
          login: null,
          active: true,
        }),
      )
    },
  }
}
