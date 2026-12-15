import type { OpeningCard, Workplace } from '../../../../src/careers/types.js'
import { interpolate } from '../../i18n/format.js'
import { messages } from './messages.js'

const months = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const oneDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function workplaceLabel(workplace: Workplace): string {
  const mode = messages.workplace[workplace.mode]
  if (workplace.mode === 'remote' || !workplace.city) return mode
  return `${mode} · ${workplace.city}`
}

export function formatRating(rating: number): string {
  return oneDecimal.format(rating)
}

export function formatQuoteMonth(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year ?? 1970, (monthNumber ?? 1) - 1, 1))
  return `${months.format(date).replace('.', '')}/${year}`
}

export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

export const remotePlace = 'remote'

export function placeOf(workplace: Workplace): string | null {
  return workplace.mode === 'remote' ? remotePlace : workplace.city
}

export function placeOptions(openings: readonly OpeningCard[]): string[] {
  const places = new Set<string>()
  for (const opening of openings) {
    const place = placeOf(opening.workplace)
    if (place) places.add(place)
  }
  return [...places].sort((a, b) => {
    if (a === remotePlace) return 1
    if (b === remotePlace) return -1
    return a.localeCompare(b, 'pt-BR')
  })
}

export function teamOptions(openings: readonly OpeningCard[]): string[] {
  return [...new Set(openings.map((opening) => opening.team))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

export type OpeningFilters = { query: string; team: string | null; place: string | null }

export function filterOpenings(openings: readonly OpeningCard[], filters: OpeningFilters): OpeningCard[] {
  const query = plain(filters.query)
  return openings.filter((opening) => {
    if (filters.team && opening.team !== filters.team) return false
    if (filters.place && placeOf(opening.workplace) !== filters.place) return false
    if (!query) return true
    return plain(`${opening.title} ${opening.team}`).includes(query)
  })
}

export function safeExternalUrl(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

export function placeLabel(place: string): string {
  return place === remotePlace ? messages.filters.remote : place
}

export function ratingTitle(source: string): string {
  return interpolate(messages.rating.title, { source })
}
