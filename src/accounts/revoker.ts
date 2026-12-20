import { keepsAccessOf } from '../access/model.js'
import { type AccessExecutor, ExecutorFailure } from '../access/ports.js'
import type { Person } from '../core/types.js'
import { matchAccounts } from './match.js'
import { readSystemLabels } from './readings.js'
import type { AccountReader, ExternalAccount, ReadSystemId } from './types.js'

export type RevokerPeople = { listPeople(): Promise<Person[]> }

export type RemoveOutcome = 'removed' | 'absent'

export type AccountRemover = {
  reader: AccountReader
  remove(account: ExternalAccount): Promise<RemoveOutcome>
}

export const systemName = (systemId: ReadSystemId) => readSystemLabels[systemId].name

export function createAccountRevoker(remover: AccountRemover, people: RevokerPeople): AccessExecutor {
  const systemId = remover.reader.systemId
  const name = systemName(systemId)
  return {
    systemId,
    removesWholeAccount: true,
    async revoke(person) {
      let accounts: ExternalAccount[]
      try {
        accounts = await remover.reader.read()
      } catch {
        throw new ExecutorFailure('lookup_failed', `Não deu para ler as contas do ${name}.`)
      }
      const everyone = await people.listPeople()
      const latest = everyone.find((item) => item.id === person.id)
      if (keepsAccessOf(latest ?? person))
        throw new ExecutorFailure(
          'still_here',
          'Esta pessoa continua na empresa, então a Colmeia não remove a conta dela.',
        )
      const known = latest ? everyone : [...everyone, person]
      const workEmail = (latest ?? person).workEmail.toLowerCase()
      const hasWorkEmail = (account: ExternalAccount) =>
        account.emails.some((email) => email.toLowerCase() === workEmail)
      const held = matchAccounts(known, accounts).holders.get(person.id) ?? []
      const sure = held.filter((account) => account.emails.length === 0 || hasWorkEmail(account))
      const doubtful = accounts.some(
        (account) =>
          account.active && !sure.includes(account) && (held.includes(account) || hasWorkEmail(account)),
      )
      let removed = false
      for (const account of sure) {
        if ((await remover.remove(account)) === 'removed') removed = true
      }
      if (doubtful)
        throw new ExecutorFailure(
          'check_by_hand',
          `Há uma conta no ${name} que pode ser desta pessoa ou de alguém com o mesmo nome. Confira e remova à mão.`,
        )
      return { outcome: removed ? 'removed' : 'absent' }
    },
  }
}

export async function sendRemoval(
  systemId: ReadSystemId,
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<RemoveOutcome> {
  const name = systemName(systemId)
  let response: Response
  try {
    response = await fetcher(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new ExecutorFailure('system_unreachable', `Não deu para falar com o ${name}.`)
  }
  if (response.status === 404) return 'absent'
  if (response.ok) return 'removed'
  if (response.status === 401 || response.status === 403)
    throw new ExecutorFailure('key_refused', `O ${name} recusou a chave de escrita da Colmeia.`)
  throw new ExecutorFailure('remove_failed', `O ${name} respondeu com erro (${response.status}).`)
}
