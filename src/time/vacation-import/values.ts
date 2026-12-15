import type { Cell } from './source.js'

const dayMs = 86_400_000
const serialEpoch = Date.UTC(1899, 11, 30)

export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function text(cell: Cell | undefined): string | null {
  if (cell === null || cell === undefined) return null
  const value = String(cell).trim()
  return value === '' ? null : value
}

const emailPattern = /[^\s<>"'(),;:]+@[^\s<>"'(),;:]+\.[^\s<>"'(),;:]+/g

export function emails(cell: Cell | undefined): string[] {
  const value = text(cell)
  if (!value) return []
  return [...value.matchAll(emailPattern)].map((match) => match[0].toLowerCase())
}

export const email = (cell: Cell | undefined): string | null => emails(cell)[0] ?? null

function validDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

type WallTime = { date: string; hour: number; minute: number; second: number }

function serialToWall(serial: number): WallTime | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) return null
  const totalSeconds = Math.round(serial * 86_400)
  const days = Math.floor(totalSeconds / 86_400)
  const seconds = totalSeconds - days * 86_400
  return {
    date: new Date(serialEpoch + days * dayMs).toISOString().slice(0, 10),
    hour: Math.floor(seconds / 3600),
    minute: Math.floor((seconds % 3600) / 60),
    second: seconds % 60,
  }
}

const serialLike = /^\d{5}(\.\d+)?$/

function wallTime(cell: Cell | undefined): WallTime | null {
  if (typeof cell === 'number') return serialToWall(cell)
  const value = text(cell)
  if (!value) return null
  if (serialLike.test(value)) return serialToWall(Number(value))
  const time = /(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)/.exec(value)
  const clock = {
    hour: time ? Number(time[1]) : 0,
    minute: time ? Number(time[2]) : 0,
    second: time?.[3] ? Number(time[3]) : 0,
  }
  if (clock.hour > 23 || clock.minute > 59 || clock.second > 59) return null
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value)
  if (iso) {
    const date = validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
    return date ? { date, ...clock } : null
  }
  const brazilian = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/.exec(value)
  if (brazilian) {
    const year = (brazilian[3] ?? '').length === 2 ? 2000 + Number(brazilian[3]) : Number(brazilian[3])
    const date = validDate(year, Number(brazilian[2]), Number(brazilian[1]))
    return date ? { date, ...clock } : null
  }
  return null
}

export const calendarDate = (cell: Cell | undefined): string | null => wallTime(cell)?.date ?? null

const offsetFormatters = new Map<string, Intl.DateTimeFormat>()

function zoneOffsetMs(at: number, timeZone: string): number {
  let format = offsetFormatters.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    offsetFormatters.set(timeZone, format)
  }
  const parts = Object.fromEntries(format.formatToParts(at).map((part) => [part.type, part.value]))
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  )
  return asUtc - Math.floor(at / 1000) * 1000
}

export function instant(cell: Cell | undefined, timeZone: string): string | null {
  const value = typeof cell === 'string' ? cell.trim() : cell
  if (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(value)
  ) {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
  }
  const wall = wallTime(value)
  if (!wall) return null
  const [year, month, day] = wall.date.split('-').map(Number) as [number, number, number]
  const guess = Date.UTC(year, month - 1, day, wall.hour, wall.minute, wall.second)
  const first = guess - zoneOffsetMs(guess, timeZone)
  return new Date(guess - zoneOffsetMs(first, timeZone)).toISOString()
}

export function decimal(cell: Cell | undefined): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null
  const value = text(cell)
  if (!value) return null
  const match = /-?\d+(?:[.,]\d+)?/.exec(value.replace(/\s/g, ''))
  return match ? Number(match[0].replace(',', '.')) : null
}

const truthy = new Set([
  'sim',
  's',
  'x',
  'yes',
  'y',
  'true',
  'verdadeiro',
  '1',
  'ok',
  'enviado',
  'enviada',
  'ativo',
  'ativa',
])
const falsy = new Set([
  'nao',
  'n',
  'no',
  'false',
  'falso',
  '0',
  'inativo',
  'inativa',
  'desligado',
  'desligada',
])

export function flag(cell: Cell | undefined): boolean | null {
  if (typeof cell === 'boolean') return cell
  if (typeof cell === 'number') return cell === 1 ? true : cell === 0 ? false : null
  const value = text(cell)
  if (!value) return null
  const normalized = normalize(value)
  if (truthy.has(normalized)) return true
  if (falsy.has(normalized)) return false
  return null
}

export type RequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled'

const statusStems: [string, RequestStatus][] = [
  ['pend', 'pending'],
  ['aguard', 'pending'],
  ['em analise', 'pending'],
  ['em aberto', 'pending'],
  ['solicitad', 'pending'],
  ['abert', 'pending'],
  ['aprov', 'approved'],
  ['approv', 'approved'],
  ['aceit', 'approved'],
  ['deferid', 'approved'],
  ['recus', 'declined'],
  ['reprov', 'declined'],
  ['negad', 'declined'],
  ['rejeit', 'declined'],
  ['indeferid', 'declined'],
  ['refus', 'declined'],
  ['declin', 'declined'],
  ['reject', 'declined'],
  ['cancel', 'cancelled'],
]

export function requestStatus(cell: Cell | undefined): RequestStatus | null {
  const value = text(cell)
  if (!value) return null
  const normalized = normalize(value)
  return statusStems.find(([stem]) => normalized.startsWith(stem))?.[1] ?? null
}

export type PeriodHint = { date: string } | { year: number }

export function periodHint(cell: Cell | undefined): PeriodHint | null {
  if (typeof cell === 'number') {
    const date = calendarDate(cell)
    return date ? { date } : null
  }
  const value = text(cell)
  if (!value) return null
  const found = /(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})/.exec(value)
  const date = found ? calendarDate(found[1] ?? null) : null
  if (date) return { date }
  const year = /\b(19|20)\d{2}\b/.exec(value)
  return year ? { year: Number(year[0]) } : null
}
