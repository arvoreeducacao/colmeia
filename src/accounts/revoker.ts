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
    async revoke(person) {
      let accounts: ExternalAccount[]
      try {
        accounts = await remover.reader.read()
      } catch {
        throw new ExecutorFailure('lookup_failed', `Não deu para ler as contas do ${name}.`)
      }
      const everyone = await people.listPeople()
      const known = everyone.some((item) => item.id === person.id) ? everyone : [...everyone, person]
      const mine = matchAccounts(known, accounts).holders.get(person.id) ?? []
      let removed = false
      for (const account of mine) {
        if ((await remover.remove(account)) === 'removed') removed = true
      }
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
