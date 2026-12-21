import type { Person } from '../core/types.js'
import type { ExternalAccount } from './types.js'

export type MatchedPerson = Pick<Person, 'id' | 'name' | 'preferredName' | 'workEmail'> &
  Partial<Pick<Person, 'status'>>

export type MatchKind = 'email' | 'alias' | 'name' | 'login'

export type AccountMatch = {
  holders: Map<string, ExternalAccount[]>
  strays: ExternalAccount[]
  how: Map<ExternalAccount, MatchKind>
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

const domainOf = (email: string) => email.toLowerCase().split('@')[1] ?? ''

const aliasWords = (email: string) =>
  words((email.split('@')[0] ?? '').replace(/[0-9]/g, ' ')).filter((word) => word.length > 1)

export function matchAccounts(
  people: readonly MatchedPerson[],
  accounts: readonly ExternalAccount[],
  options: { namesOverOwnEmails?: boolean } = {},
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
  const ownDomains = new Set(people.map((person) => domainOf(person.workEmail)).filter(Boolean))
  const current = people.filter((person) => person.status !== 'offboarded')
  const currentByName = uniqueIndex(current.map((person) => [fullName(person.name), person.id]))
  const left = new Map(
    people
      .filter((person) => person.status === 'offboarded')
      .map((person) => [person.id, fullName(person.name)]),
  )
  const settle = (id: string) => {
    const leftName = left.get(id)
    return (leftName ? currentByName.get(leftName) : undefined) ?? id
  }
  const nameWords = people.map((person) => ({
    id: person.id,
    names: [person.name, person.preferredName].flatMap((name) => (name ? [words(name)] : [])),
  }))
  const byAlias = (email: string) => {
    const wanted = aliasWords(email)
    if (wanted.length < 2) return undefined
    const found = new Set(
      nameWords
        .filter(({ names }) =>
          names.some((name) => name[0] === wanted[0] && wanted.every((word) => name.includes(word))),
        )
        .map(({ id }) => settle(id)),
    )
    return found.size === 1 ? [...found][0] : undefined
  }
  const holders = new Map<string, ExternalAccount[]>()
  const strays: ExternalAccount[] = []
  const how = new Map<ExternalAccount, MatchKind>()
  for (const account of accounts) {
    if (!account.active) continue
    const ownEmails = account.emails.filter((email) => ownDomains.has(domainOf(email)))
    const byWorkEmail = account.emails.map((email) => byEmail.get(email.toLowerCase())).find(Boolean)
    const alias = byWorkEmail ? undefined : ownEmails.map(byAlias).find(Boolean)
    const named =
      byWorkEmail || alias || (ownEmails.length > 0 && !options.namesOverOwnEmails) || !account.name
        ? undefined
        : byName.get(fullName(account.name))
    const logged =
      byWorkEmail || alias || named || !account.login ? undefined : byLocalPart.get(compact(account.login))
    const found: [string, MatchKind] | undefined = byWorkEmail
      ? [byWorkEmail, 'email']
      : alias
        ? [alias, 'alias']
        : named
          ? [named, 'name']
          : logged
            ? [logged, 'login']
            : undefined
    if (!found) {
      strays.push(account)
      continue
    }
    const personId = settle(found[0])
    how.set(account, found[1])
    holders.set(personId, [...(holders.get(personId) ?? []), account])
  }
  return { holders, strays, how }
}
