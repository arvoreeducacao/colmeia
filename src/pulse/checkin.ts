import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { addDays } from '../flows/model.js'
import type { Launches } from '../launches/store.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { Question } from './model.js'
import type { PulseService } from './service.js'

export const checkinQuestions: Question[] = [
  { key: 'mood', kind: 'scale', topic: 'Bem-estar', text: 'Nesta semana eu me senti bem no trabalho.' },
  {
    key: 'load',
    kind: 'scale',
    topic: 'Carga de trabalho',
    text: 'Nesta semana a minha carga de trabalho coube no meu tempo.',
  },
]

export const CHECKIN_DROP = 0.5
export const CHECKIN_BASELINE_WEEKS = 3
export const CHECKIN_MIN_BASELINE = 2

const suggestions: Record<string, string> = {
  load: 'a liderança revisa as prioridades com o time nesta semana e tira da fila o que pode esperar.',
  mood: 'a liderança abre uma conversa de time sobre como as coisas estão, e Gente oferece apoio a quem lidera.',
}

const decimal = (value: number) => value.toFixed(1).replace('.', ',')
const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

export const checkinText = {
  name: (week: string) => `Check-in da semana ${shortDate(week)}`,
  drop: (input: {
    group: string | null
    topic: string
    previous: number
    current: number
    answers: number
    question: string
    url: string
  }) =>
    `O check-in da semana caiu ${input.group ? `no time ${input.group}` : 'na empresa toda'}: ${input.topic.toLowerCase()} foi de ${decimal(input.previous)} para ${decimal(input.current)} (de 1 a 5), com ${input.answers} respostas. Sugestão: ${suggestions[input.question] ?? suggestions.mood} Eu acompanho o próximo check-in. <${input.url}|Ver na Colmeia>`,
}

export class CheckinStore {
  constructor(private readonly pool: Pool) {}

  async latestWeek(): Promise<string | null> {
    const { rows } = await this.pool.query<{ week: string }>(
      'SELECT week::text AS week FROM checkin_surveys ORDER BY week DESC LIMIT 1',
    )
    return rows[0]?.week ?? null
  }

  async create(surveyId: string, week: string): Promise<void> {
    await this.pool.query(
      'INSERT INTO checkin_surveys (survey_id, week) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [surveyId, week],
    )
  }

  async unread(): Promise<{ surveyId: string; week: string }[]> {
    const { rows } = await this.pool.query<{ survey_id: string; week: string }>(
      `SELECT c.survey_id, c.week::text AS week FROM checkin_surveys c
       JOIN pulse_surveys s ON s.id = c.survey_id
       WHERE s.status = 'closed' AND c.trend_read_at IS NULL ORDER BY c.week`,
    )
    return rows.map((row) => ({ surveyId: row.survey_id, week: row.week }))
  }

  async before(week: string, limit: number): Promise<string[]> {
    const { rows } = await this.pool.query<{ survey_id: string }>(
      `SELECT c.survey_id FROM checkin_surveys c JOIN pulse_surveys s ON s.id = c.survey_id
       WHERE c.week < $1 AND s.status = 'closed' ORDER BY c.week DESC LIMIT $2`,
      [week, limit],
    )
    return rows.map((row) => row.survey_id)
  }

  async markRead(surveyId: string): Promise<void> {
    await this.pool.query('UPDATE checkin_surveys SET trend_read_at = now() WHERE survey_id = $1', [surveyId])
  }

  async recordAlert(input: {
    surveyId: string
    groupKey: string
    questionKey: string
    current: number
    previous: number
    answers: number
  }): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO checkin_alerts (survey_id, group_key, question_key, current, previous, answers)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [input.surveyId, input.groupKey, input.questionKey, input.current, input.previous, input.answers],
    )
    return (rowCount ?? 0) > 0
  }
}

export type WeeklyCheckinDeps = {
  pulse: Pick<PulseService, 'openCheckin' | 'groupMeans' | 'today'>
  store: CheckinStore
  launches: Launches
  roles: { holders(role: 'people_team'): Promise<string[]> }
  core: Pick<CoreStore, 'getPerson'>
  direct?: SlackDirect | null
  baseUrl: string
}

export function mondayOf(day: string): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()
  return addDays(day, -((weekday + 6) % 7))
}

export class WeeklyCheckin {
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(private readonly deps: WeeklyCheckinDeps) {}

  async runOnce(): Promise<{ opened: string | null; alerts: number }> {
    const launch = await this.deps.launches.get('weekly_checkin')
    if (!launch.enabled || !launch.changedBy) return { opened: null, alerts: 0 }
    const opened = await this.openWeek(launch.changedBy)
    const alerts = await this.readTrends()
    return { opened, alerts }
  }

  private async openWeek(createdBy: string): Promise<string | null> {
    const today = this.deps.pulse.today()
    const week = mondayOf(today)
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay()
    if (weekday < 1 || weekday > 3) return null
    if ((await this.deps.store.latestWeek()) === week) return null
    const id = await this.deps.pulse.openCheckin(
      createdBy,
      checkinText.name(week),
      checkinQuestions,
      addDays(week, 4),
    )
    if (id) await this.deps.store.create(id, week)
    return id
  }

  private async readTrends(): Promise<number> {
    let alerts = 0
    for (const checkin of await this.deps.store.unread()) {
      const current = await this.deps.pulse.groupMeans(checkin.surveyId, 'checkin_trend')
      const earlier = await Promise.all(
        (await this.deps.store.before(checkin.week, CHECKIN_BASELINE_WEEKS)).map((id) =>
          this.deps.pulse.groupMeans(id, 'checkin_trend'),
        ),
      )
      for (const group of current) {
        let worst: { question: string; previous: number; current: number; drop: number } | null = null
        for (const [question, value] of Object.entries(group.means)) {
          const history = earlier.flatMap((groups) => {
            const mean = groups.find((item) => item.key === group.key)?.means[question]
            return mean === undefined ? [] : [mean]
          })
          if (history.length < CHECKIN_MIN_BASELINE) continue
          const previous = history.reduce((sum, mean) => sum + mean, 0) / history.length
          const drop = previous - value
          if (drop >= CHECKIN_DROP && (!worst || drop > worst.drop))
            worst = { question, previous, current: value, drop }
        }
        if (!worst) continue
        const recorded = await this.deps.store.recordAlert({
          surveyId: checkin.surveyId,
          groupKey: group.key,
          questionKey: worst.question,
          current: worst.current,
          previous: worst.previous,
          answers: group.answered,
        })
        if (!recorded) continue
        alerts++
        const topic = checkinQuestions.find((item) => item.key === worst.question)?.topic ?? worst.question
        await this.tellPeopleTeam(
          checkinText.drop({
            group: group.teamName,
            topic,
            previous: worst.previous,
            current: worst.current,
            answers: group.answered,
            question: worst.question,
            url: `${this.deps.baseUrl.replace(/\/$/, '')}/climate/surveys/${checkin.surveyId}`,
          }),
        )
      }
      await this.deps.store.markRead(checkin.surveyId)
    }
    return alerts
  }

  private async tellPeopleTeam(text: string) {
    const direct = this.deps.direct
    if (!direct) return
    for (const id of await this.deps.roles.holders('people_team')) {
      const person: Person | undefined = await this.deps.core.getPerson(id)
      if (!person || (person.status !== 'active' && person.status !== 'onboarding')) continue
      try {
        const userId = await direct.userByEmail(person.workEmail.toLowerCase())
        if (userId) await direct.direct(userId, { text })
      } catch (error) {
        console.error('check-in alert not sent', error instanceof Error ? error.message : error)
      }
    }
  }

  start(intervalMs = 30 * 60_000): void {
    if (this.timer) return
    const tick = () => {
      if (this.running) return
      this.running = true
      this.runOnce()
        .catch((error: unknown) =>
          console.error('weekly check-in failed', error instanceof Error ? error.message : error),
        )
        .finally(() => {
          this.running = false
        })
    }
    this.timer = setInterval(tick, intervalMs)
    this.timer.unref()
  }
}
