const pluralRules = new Intl.PluralRules('pt-BR')

export type PluralForms = { zero?: string; one: string; other: string }

export function plural(count: number, forms: PluralForms): string {
  const counted = count !== 0 && pluralRules.select(count) === 'one' ? forms.one : forms.other
  const template = count === 0 ? (forms.zero ?? forms.other) : counted
  return template.replaceAll('{count}', count.toLocaleString('pt-BR'))
}

export function interpolate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key]
    return value === undefined ? match : String(value)
  })
}

const calendarDate = /^(\d{4})-(\d{2})-(\d{2})$/

export function formatCalendarDate(value: string, style: 'short' | 'long' = 'short'): string {
  const match = calendarDate.exec(value)
  if (!match) return value
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  const options: Intl.DateTimeFormatOptions =
    style === 'short'
      ? { day: 'numeric', month: 'short', timeZone: 'UTC' }
      : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
  return new Intl.DateTimeFormat('pt-BR', options).format(date).replace('.', '')
}

export function initials(name: string): string {
  const parts = name
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s+/)
    .map((part) => part.match(/[\p{L}\p{N}]/u)?.[0] ?? '')
    .filter(Boolean)
  const first = parts[0] ?? ''
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}
