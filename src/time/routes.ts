import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { canRead } from '../core/policy.js'
import type { Tier } from '../core/types.js'
import {
  addDays,
  clockStatus,
  eachDate,
  localDate,
  monthOf,
  summarizePeriod,
  type WorkDay,
  weekOf,
} from './clock.js'
import type { TimeConfig } from './config.js'
import { holidaysBetween } from './holidays.js'
import type { PeopleDirectory } from './ports.js'
import type { TimeClockRepository } from './repository.js'

export const timeClockTier: Tier = 'personal'

export type TimeClockRoutesDeps = {
  repository: TimeClockRepository
  people: PeopleDirectory
  config: Pick<TimeConfig, 'timeZone' | 'extraDaysOff' | 'punchUrl' | 'pontotel'>
  now?: () => Date
}

const monthQuery = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
})

const dayView = (day: WorkDay, daysOff: ReadonlySet<string>) => ({
  date: day.date,
  workedMinutes: day.workedMinutes,
  expectedMinutes: day.expectedMinutes,
  balanceMinutes: day.balanceMinutes,
  incomplete: day.incomplete,
  dayOff: daysOff.has(day.date),
  punches: day.punches.map(({ time, kind }) => ({ time, kind })),
})

export function createTimeClockRoutes(deps: TimeClockRoutesDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const now = deps.now ?? (() => new Date())
  const { timeZone } = deps.config
  const connected = deps.config.pontotel?.write === true

  const daysOffFor = async (personId: string, from: string, to: string, today: string) => {
    const daysOff = holidaysBetween(from, to, deps.config.extraDaysOff)
    for (const leave of await deps.repository.listLeaves(personId)) {
      const end = leave.endDate ?? today
      const [, start = from] = [from, leave.startDate].sort()
      const [stop = to] = [to, end].sort()
      for (const date of eachDate(start, stop)) {
        daysOff.add(date)
      }
    }
    return daysOff
  }

  const period = async (viewerId: string, personId: string, from: string, to: string, at: Date) => {
    const today = localDate(at, timeZone)
    const punches = await deps.repository.listPunches(
      { personId: viewerId, purpose: 'time_clock' },
      personId,
      `${addDays(from, -1)}T00:00:00.000Z`,
      `${addDays(to, 1)}T23:59:59.999Z`,
    )
    const daysOff = await daysOffFor(personId, from, to, today)
    return { ...summarizePeriod({ punches, from, to, now: at, timeZone, daysOff }), daysOff }
  }

  app.get('/me/clock', async (c) => {
    const viewer = c.get('viewer')
    const at = now()
    const today = localDate(at, timeZone)
    const week = weekOf(today)
    const month = monthOf(today)
    const [from] = [month.from, week.from].sort()
    const monthPeriod = await period(viewer.personId, viewer.personId, from ?? week.from, week.to, at)
    const day = monthPeriod.days.find((d) => d.date === today)
    const inRange = (from: string, to: string) =>
      monthPeriod.days.filter((d) => d.date >= from && d.date <= to)
    const sum = (days: WorkDay[]) => days.reduce((total, d) => total + d.balanceMinutes, 0)
    return c.json({
      date: today,
      status: day ? clockStatus(day) : 'not_started',
      openSince: day?.openSince ?? null,
      workedMinutes: day?.workedMinutes ?? 0,
      punches: day?.punches.map(({ time, kind }) => ({ time, kind })) ?? [],
      week: inRange(week.from, week.to).map((d) => dayView(d, monthPeriod.daysOff)),
      weekBalanceMinutes: sum(inRange(week.from, week.to)),
      monthBalanceMinutes: sum(inRange(month.from, month.to)),
      punchUrl: deps.config.punchUrl ?? null,
      connected,
    })
  })

  app.get('/people/:personId/month', async (c) => {
    const viewer = c.get('viewer')
    const query = monthQuery.safeParse(c.req.query())
    if (!query.success) return c.json({ error: 'invalid_month' }, 400)
    const personId = c.req.param('personId')
    const lines = await deps.people.reportingLines()
    if (!lines.has(personId)) return c.json({ error: 'not_found' }, 404)
    if (!canRead(viewer, personId, timeClockTier, lines)) return c.json({ error: 'forbidden' }, 403)
    const at = now()
    const month = monthOf(query.data.month ? `${query.data.month}-01` : localDate(at, timeZone))
    const result = await period(viewer.personId, personId, month.from, month.to, at)
    return c.json({
      personId,
      month: month.from.slice(0, 7),
      days: result.days.map((d) => dayView(d, result.daysOff)),
      balanceMinutes: result.balanceMinutes,
      connected,
    })
  })

  return app
}
