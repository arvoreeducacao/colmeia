const offsetMinutes = -180
const startHour = 9
const endHour = 18
const minute = 60_000
const day = 24 * 60 * minute

function isWeekday(moment: Date): boolean {
  const local = new Date(moment.getTime() + offsetMinutes * minute)
  const weekday = local.getUTCDay()
  return weekday >= 1 && weekday <= 5
}

function momentOnDay(from: Date, dayIndex: number, random: () => number): Date {
  const local = new Date(from.getTime() + offsetMinutes * minute)
  const hour = startHour + Math.floor(random() * (endHour - startHour))
  const minutes = Math.floor(random() * 60)
  const utc = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + dayIndex,
    hour,
    minutes,
  )
  return new Date(utc - offsetMinutes * minute)
}

export function businessMoment(from: Date, windowDays: number, random: () => number): Date {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const dayIndex = Math.floor(random() * windowDays)
    const moment = momentOnDay(from, dayIndex, random)
    if (isWeekday(moment) && moment.getTime() > from.getTime()) return moment
  }
  for (let dayIndex = 1; dayIndex <= 7; dayIndex += 1) {
    const moment = momentOnDay(from, dayIndex, () => 0)
    if (isWeekday(moment)) return moment
  }
  return new Date(from.getTime() + day)
}

export function isBusinessHour(moment: Date): boolean {
  const local = new Date(moment.getTime() + offsetMinutes * minute)
  const hour = local.getUTCHours()
  return isWeekday(moment) && hour >= startHour && hour < endHour
}
