import type { Person } from '../core/types.js'
import type { ExternalAccount } from './types.js'

export type MatchedPerson = Pick<Person, 'id' | 'name' | 'preferredName' | 'workEmail'> &
  Partial<Pick<Person, 'status'>>

export type AccountMatch = {
  holders: Map<string, ExternalAccount[]>
  strays: ExternalAccount[]
}

const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const words = (value: string) =>
  plain(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

const fullName = (value: string) => words(value).join(' ')

const compact = (value: string) => words(value).join('')

function uniqueIndex(entries: [string, string][]): Map<string, string> {
  const seen = new Map<string, string | null>()
  for (const [key, id] of entries) {
    if (!key) continue
    const current = seen.get(key)
    seen.set(key, current === undefined || current === id ? id : null)
  }
  return new Map([...seen].filter((entry): entry is [string, string] => entry[1] !== null))
}

export function matchAccounts(
  people: readonly MatchedPerson[],
  accounts: readonly ExternalAccount[],
): AccountMatch {
  const byEmail = uniqueIndex(people.map((person) => [person.workEmail.toLowerCase(), person.id]))
  const byName = uniqueIndex(
    people.flatMap((person) =>
      [person.name, person.preferredName].flatMap((name) => (name ? [[fullName(name), person.id]] : [])),
    ) as [string, string][],
  )
  const byLocalPart = uniqueIndex(
    people.map((person) => [compact(person.workEmail.split('@')[0] ?? ''), person.id]),
  )
  const current = people.filter((person) => person.status !== 'offboarded')
  const currentByName = uniqueIndex(current.map((person) => [fullName(person.name), person.id]))
  const left = new Map(
    people
      .filter((person) => person.status === 'offboarded')
      .map((person) => [person.id, fullName(person.name)]),
  )
  const holders = new Map<string, ExternalAccount[]>()
  const strays: ExternalAccount[] = []
  for (const account of accounts) {
    if (!account.active) continue
    const matched =
      account.emails.map((email) => byEmail.get(email.toLowerCase())).find(Boolean) ??
      (account.name ? byName.get(fullName(account.name)) : undefined) ??
      (account.login ? byLocalPart.get(compact(account.login)) : undefined)
    const leftName = matched ? left.get(matched) : undefined
    const personId = (leftName ? currentByName.get(leftName) : undefined) ?? matched
    if (!personId) {
      strays.push(account)
      continue
    }
    holders.set(personId, [...(holders.get(personId) ?? []), account])
  }
  return { holders, strays }
}
