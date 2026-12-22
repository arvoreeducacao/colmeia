import { localClock } from '../admission/time.js'
import { localDate } from '../flows/engine.js'
import { addDays } from '../flows/model.js'
import { holidaysBetween } from '../time/holidays.js'
import { isRestDay } from '../time/time-off/rules.js'

const TICK_MS = 5 * 60 * 1000
const OPENS = '09:00'
const CLOSES = '18:00'

export type WaitingAsk = { askedAt: Date; remindedOn: string | null }

export function reminderIsDue(
  ask: WaitingAsk,
  now: Date,
  timeZone: string,
  extraDaysOff: readonly string[] = [],
): boolean {
  const today = localDate(now, timeZone)
  const time = localClock(now, timeZone)
  const asked = localDate(ask.askedAt, timeZone)
  if (today <= asked || time < OPENS || time >= CLOSES) return false
  const holidays = holidaysBetween(asked, today, extraDaysOff)
  if (isRestDay(today, holidays)) return false
  if (ask.remindedOn) return ask.remindedOn < today
  let workdays = 0
  for (let day = addDays(asked, 1); day <= today; day = addDays(day, 1))
    if (!isRestDay(day, holidays)) workdays += 1
  if (workdays > 1) return true
  return !isRestDay(asked, holidays) && time >= localClock(ask.askedAt, timeZone)
}

export class AskReminder {
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(private readonly remind: () => Promise<unknown>) {}

  start(intervalMs = TICK_MS): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      await this.remind()
    } catch (error) {
      console.error('exit ask reminder failed', error instanceof Error ? error.message : error)
    } finally {
      this.ticking = false
    }
  }
}
