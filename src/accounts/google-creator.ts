import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { keepsAccessOf } from '../access/model.js'
import { type AccessExecutor, ExecutorFailure } from '../access/ports.js'
import type { Person } from '../core/types.js'
import { federatedGoogleToken, type GoogleFederationConfig } from './google-federation.js'
import { READ_TIMEOUT_MS } from './http.js'

export const GOOGLE_USERS_SCOPE = 'https://www.googleapis.com/auth/admin.directory.user'
const USERS_URL = 'https://admin.googleapis.com/admin/directory/v1/users'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1)

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown')

export type RecoveryEmail = (personId: string) => Promise<string | null>

type Grant = NonNullable<AccessExecutor['grant']>

const createdSchema = z.object({ id: z.string().min(1) })
const foundSchema = z.object({ primaryEmail: z.string() })

export function splitName(name: string): { givenName: string; familyName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const givenName = parts[0] ?? name.trim()
  const familyName = parts.slice(1).join(' ') || givenName
  return { givenName: givenName.slice(0, 60), familyName: familyName.slice(0, 60) }
}

export function googleCreator(
  federation: GoogleFederationConfig,
  deps: {
    recoveryEmail: RecoveryEmail
    fetcher?: typeof fetch
    writeToken?: () => Promise<string>
    password?: () => string
  },
): Grant {
  const fetcher = deps.fetcher ?? fetch
  const writeToken = deps.writeToken ?? federatedGoogleToken(federation, GOOGLE_USERS_SCOPE, fetcher)
  const password = deps.password ?? (() => randomBytes(24).toString('base64url'))

  const tokenOrFail = async () => {
    try {
      return await writeToken()
    } catch (error) {
      console.error('google create token failed', messageOf(error))
      throw new ExecutorFailure(
        'write_access_failed',
        'A Colmeia não conseguiu a permissão de escrita no Google. Tente de novo e, se repetir, confira a configuração do Google.',
      )
    }
  }

  const exists = async (primaryEmail: string): Promise<boolean> => {
    const token = await tokenOrFail()
    let response: Response
    try {
      response = await fetcher(`${USERS_URL}/${encodeURIComponent(primaryEmail)}`, {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
    } catch {
      throw new ExecutorFailure('system_unreachable', 'Não deu para falar com o Google.')
    }
    if (response.status === 404) return false
    if (response.ok) {
      const found = foundSchema.safeParse(await response.json().catch(() => null))
      return found.success && found.data.primaryEmail.toLowerCase() === primaryEmail
    }
    throw new ExecutorFailure('lookup_failed', `O Google respondeu com erro (${response.status}).`)
  }

  return async (person: Person) => {
    if (!keepsAccessOf(person))
      throw new ExecutorFailure(
        'left',
        'Esta pessoa não está mais na empresa, então a Colmeia não cria a conta.',
      )
    const primaryEmail = person.workEmail?.trim().toLowerCase()
    if (!primaryEmail || !EMAIL.test(primaryEmail))
      throw new ExecutorFailure('no_work_email', 'A pessoa não tem e-mail de trabalho no cadastro.')
    let recovery: string | null
    try {
      recovery = (await deps.recoveryEmail(person.id))?.trim().toLowerCase() || null
    } catch (error) {
      console.error('google create recovery read failed', messageOf(error))
      throw new ExecutorFailure('recovery_unreadable', 'Não deu para ler o e-mail pessoal da pessoa.')
    }
    if (!recovery || !EMAIL.test(recovery) || domainOf(recovery) === domainOf(primaryEmail)) {
      if (await exists(primaryEmail)) return { outcome: 'existing', accountRef: primaryEmail }
      throw new ExecutorFailure(
        'needs_person',
        'Falta o e-mail pessoal no cadastro. Sem ele, a pessoa não consegue criar a senha do Google.',
      )
    }
    const token = await tokenOrFail()
    let response: Response
    try {
      response = await fetcher(USERS_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          primaryEmail,
          name: splitName(person.name),
          password: password(),
          changePasswordAtNextLogin: true,
          recoveryEmail: recovery,
        }),
        redirect: 'manual',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
    } catch {
      throw new ExecutorFailure('system_unreachable', 'Não deu para falar com o Google.')
    }
    if (response.status === 409) return { outcome: 'existing', accountRef: primaryEmail }
    if (response.status === 401 || response.status === 403)
      throw new ExecutorFailure('key_refused', 'O Google recusou a permissão de criar contas da Colmeia.')
    if (!response.ok)
      throw new ExecutorFailure('create_failed', `O Google respondeu com erro (${response.status}).`)
    const created = createdSchema.safeParse(await response.json().catch(() => undefined))
    return { outcome: 'created', accountRef: created.success ? created.data.id : primaryEmail }
  }
}
