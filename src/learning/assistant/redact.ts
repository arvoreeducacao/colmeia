import type { Person } from '../../core/types.js'

export type Asker = Pick<Person, 'name' | 'preferredName' | 'workEmail'>

export const hiddenName = '[nome]'
const connectors = new Set(['da', 'das', 'de', 'do', 'dos', 'e'])

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const words = (text: string) => plain(text).match(/\p{L}+/gu) ?? []

export function withoutAsker(text: string, asker: Asker | undefined): string {
  if (!asker) return text
  const email = asker.workEmail?.trim()
  const kept = email
    ? text.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), hiddenName)
    : text
  const own = new Set(
    [...words(asker.name), ...words(asker.preferredName ?? '')].filter(
      (word) => word.length > 1 && !connectors.has(word),
    ),
  )
  return kept
    .normalize('NFC')
    .split(/(\[nome\])/)
    .map((part) =>
      part === hiddenName
        ? part
        : part.replace(/[\p{L}\p{M}]+/gu, (word) => (own.has(plain(word)) ? hiddenName : word)),
    )
    .join('')
    .replace(/\[nome\](?:\s+(?:d[aeo]s?|e)?\s*\[nome\])+/giu, hiddenName)
}
