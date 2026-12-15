import { addDays, eachDate } from './clock.js'

const fixed = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']

export function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function nationalHolidays(year: number): string[] {
  return [...fixed.map((day) => `${year}-${day}`), addDays(easterSunday(year), -2)].sort()
}

export function holidaysBetween(from: string, to: string, extraDaysOff: readonly string[] = []): Set<string> {
  const years = new Set(eachDate(from, to).map((date) => Number(date.slice(0, 4))))
  const all = [...years].flatMap(nationalHolidays).concat(extraDaysOff)
  return new Set(all.filter((date) => date >= from && date <= to))
}
