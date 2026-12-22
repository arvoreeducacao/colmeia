import { isContractor } from '../time/time-off/rules.js'
import type { LinkContract, OwnLink, QuickLink } from './model.js'

const words = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)

export function contractOf(stored: string | null | undefined): LinkContract | null {
  if (!stored) return null
  if (isContractor(stored)) return 'pj'
  const found = words(stored)
  if (found.some((word) => word.startsWith('estag'))) return 'internship'
  return found.includes('clt') ? 'clt' : null
}

export function linksFor(links: readonly QuickLink[], contract: LinkContract | null): OwnLink[] {
  return links
    .filter((link) => link.contracts.length === 0 || (contract !== null && link.contracts.includes(contract)))
    .map(({ id, place, title, note, url, contracts }) => ({ id, place, title, note, url, contracts }))
}

export const needsContract = (links: readonly QuickLink[], contract: LinkContract | null) =>
  contract === null && links.some((link) => link.place === 'benefits' && link.contracts.length > 0)
