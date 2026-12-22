const offsetMinutes = -180
const minute = 60_000
const day = 24 * 60 * minute

export type SendWindow = { sendDays: readonly number[]; startHour: number; endHour: number }

export const businessHours: SendWindow = { sendDays: [1, 2, 3, 4, 5], startHour: 9, endHour: 18 }

function local(moment: Date): Date {
  return new Date(moment.getTime() + offsetMinutes * minute)
}

function isSendDay(moment: Date, window: SendWindow): boolean {
  return window.sendDays.includes(local(moment).getUTCDay())
}

function momentOnDay(from: Date, dayIndex: number, window: SendWindow, random: () => number): Date {
  const start = local(from)
  const hour = window.startHour + Math.floor(random() * (window.endHour - window.startHour))
  const minutes = Math.floor(random() * 60)
  const utc = Date.UTC(
    start.getUTCFullYear(),
    start.getUTCMonth(),
    start.getUTCDate() + dayIndex,
    hour,
    minutes,
  )
  return new Date(utc - offsetMinutes * minute)
}

export function momentWithin(
  from: Date,
  windowDays: number,
  window: SendWindow,
  random: () => number,
  notBefore: Date = from,
): Date {
  const valid = (moment: Date) => isSendDay(moment, window) && moment.getTime() > notBefore.getTime()
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const moment = momentOnDay(from, Math.floor(random() * windowDays), window, random)
    if (valid(moment)) return moment
  }
  for (let dayIndex = 0; dayIndex <= windowDays + 7; dayIndex += 1) {
    const moment = momentOnDay(from, dayIndex, window, () => 0)
    if (valid(moment)) return moment
  }
  return new Date(notBefore.getTime() + day)
}

export function businessMoment(from: Date, windowDays: number, random: () => number): Date {
  return momentWithin(from, windowDays, businessHours, random)
}

export function isSendHour(moment: Date, window: SendWindow): boolean {
  const hour = local(moment).getUTCHours()
  return isSendDay(moment, window) && hour >= window.startHour && hour < window.endHour
}

export function isBusinessHour(moment: Date): boolean {
  return isSendHour(moment, businessHours)
}
