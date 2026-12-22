import type { Viewer } from '../../core/types.js'
import { onboardingTypeId } from '../content.js'
import { localDate } from '../model.js'
import { LearningError, type LearningService, type TrackProgress } from '../service.js'
import type { SurveyStore } from '../survey/store.js'
import {
  type ContentView,
  contentViews,
  daysBetween,
  isStalled,
  latest,
  type PersonWatch,
  stoppedAt,
  wasQuick,
  workdaysWithout,
} from './model.js'
import type { VisitStore, VisitTotal } from './store.js'

export const countedSince = '2026-12-22'
export const newcomerDays = 30
const trackReminder = ''

export type TrackWatch = {
  countedSince: string
  people: PersonWatch[]
}

export type PersonViews = {
  countedSince: string
  track: { id: string; title: string }
  person: { id: string; name: string }
  completed: boolean
  seconds: number
  stoppedAt: string | null
  contents: ContentView[]
  remindedOn: string | null
}

export type TrackReminders = { sent: number; failed: number }

type Reached = TrackProgress['people'][number]

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const reminderText = (name: string, title: string, next: string, url: string) =>
  `Oi, ${firstName(name)}! Ainda falta terminar a trilha "${title}". O próximo conteúdo é "${next}": <${url}|continuar na Colmeia>.`

const byPerson = (visits: readonly VisitTotal[]) => {
  const grouped = new Map<string, VisitTotal[]>()
  for (const visit of visits) {
    const own = grouped.get(visit.personId)
    if (own) own.push(visit)
    else grouped.set(visit.personId, [visit])
  }
  return grouped
}

const nextContent = (person: Reached) =>
  person.path.units.flatMap((unit) => unit.lessons).find((lesson) => lesson.state === 'now')

export class VisitService {
  constructor(
    private readonly deps: {
      learning: LearningService
      store: VisitStore
      reminders: Pick<SurveyStore, 'reminders' | 'addReminder'>
      notify?: (personId: string, text: string) => Promise<boolean>
      baseUrl: string
      timeZone: string
      now?: () => Date
    },
  ) {}

  private now() {
    return this.deps.now?.() ?? new Date()
  }

  private day(at: string | Date) {
    return localDate(new Date(at), this.deps.timeZone)
  }

  private guard(viewer: Viewer) {
    if (!viewer.roles.includes('people_team')) throw new LearningError('forbidden')
  }

  async record(
    viewer: Viewer,
    trackId: string,
    lessonId: string,
    input: { visitId: string; seconds: number },
  ): Promise<void> {
    const { store, learning } = this.deps
    const at = this.now().toISOString()
    const visit = { id: input.visitId, personId: viewer.personId, trackId, lessonId }
    if (await store.touch(visit, input.seconds, at)) return
    await learning.lesson(viewer, trackId, lessonId)
    await store.open(visit, at)
  }

  private lastAt(person: Reached, views: readonly ContentView[]): string | null {
    return latest([...views.map((view) => view.lastAt), ...person.completedAt.values()])
  }

  private async remindedOn(trackId: string): Promise<Map<string, string>> {
    const sent = await this.deps.reminders.reminders({ trackId, lessonId: trackReminder })
    return new Map(sent.map((item) => [item.personId, this.day(item.sentAt)]))
  }

  async people(viewer: Viewer, trackId: string): Promise<TrackWatch> {
    this.guard(viewer)
    const { learning, store } = this.deps
    const [progress, totals, reminded] = await Promise.all([
      learning.progress(trackId),
      store.totals(),
      this.remindedOn(trackId),
    ])
    const visits = byPerson(totals)
    const today = this.day(this.now())
    return {
      countedSince,
      people: progress.people.map((person) => {
        const views = contentViews(person.path, visits.get(person.id) ?? [])
        const lastAt = this.lastAt(person, views)
        const opened = views.some((view) => view.opens > 0)
        const idleDays = lastAt && !person.path.completed ? daysBetween(this.day(lastAt), today) : null
        return {
          personId: person.id,
          seconds: opened ? views.reduce((sum, view) => sum + view.seconds, 0) : null,
          lastAt,
          idleDays,
          stalled: isStalled(idleDays) && nextContent(person) !== undefined,
          quick: person.path.completed && wasQuick(views, person.completedAt),
          remindedOn: reminded.get(person.id) ?? null,
        }
      }),
    }
  }

  private async views(trackId: string, personId: string): Promise<PersonViews> {
    const { learning, store } = this.deps
    const [progress, visits] = await Promise.all([
      learning.progress(trackId, personId),
      store.totals(personId),
    ])
    const person = progress.people[0]
    if (!person) throw new LearningError('not_found')
    const contents = contentViews(person.path, visits)
    return {
      countedSince,
      track: progress.track,
      person: { id: person.id, name: person.name },
      completed: person.path.completed,
      seconds: contents.reduce((sum, view) => sum + view.seconds, 0),
      stoppedAt: person.path.completed ? null : (stoppedAt(contents)?.title ?? null),
      contents,
      remindedOn: null,
    }
  }

  async person(viewer: Viewer, trackId: string, personId: string): Promise<PersonViews> {
    this.guard(viewer)
    const [views, reminded] = await Promise.all([this.views(trackId, personId), this.remindedOn(trackId)])
    return { ...views, remindedOn: reminded.get(personId) ?? null }
  }

  mine(viewer: Viewer, trackId: string): Promise<PersonViews> {
    return this.views(trackId, viewer.personId)
  }

  private async send(
    track: TrackProgress['track'],
    person: Reached,
    sentBy: string | null,
    sentAt: string,
  ): Promise<boolean | null> {
    const next = nextContent(person)
    if (!next) return null
    const { reminders, notify, baseUrl } = this.deps
    const url = `${baseUrl.replace(/\/$/, '')}/me/tracks?track=${encodeURIComponent(track.id)}`
    const note = { personId: person.id, trackId: track.id, lessonId: trackReminder, sentAt }
    if (sentBy === null && !(await reminders.addReminder(note, null))) return null
    const text = reminderText(person.name, track.title, next.title, url)
    const sent = (await notify?.(person.id, text).catch(() => false)) ?? false
    if (sent && sentBy !== null) await reminders.addReminder(note, sentBy)
    return sent
  }

  async remind(viewer: Viewer, trackId: string, personId?: string): Promise<TrackReminders> {
    this.guard(viewer)
    const [progress, reminded] = await Promise.all([
      this.deps.learning.progress(trackId, personId),
      this.remindedOn(trackId),
    ])
    const today = this.day(this.now())
    const result: TrackReminders = { sent: 0, failed: 0 }
    for (const person of progress.people) {
      if (person.path.completed || reminded.get(person.id) === today) continue
      const sent = await this.send(progress.track, person, viewer.personId, this.now().toISOString())
      if (sent === true) result.sent += 1
      if (sent === false) result.failed += 1
    }
    return result
  }

  async remindIdle(): Promise<TrackReminders> {
    const result: TrackReminders = { sent: 0, failed: 0 }
    const now = this.now()
    const today = this.day(now)
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: this.deps.timeZone,
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(now)
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
    const hour = Number(part('hour'))
    if (['Sat', 'Sun'].includes(part('weekday')) || hour < 9 || hour >= 18) return result
    const { learning, store } = this.deps
    const tracks = (await learning.catalog()).filter((track) => track.type === onboardingTypeId)
    if (tracks.length === 0) return result
    const visits = byPerson(await store.totals())
    for (const { id } of tracks) {
      const [progress, reminded] = await Promise.all([learning.progress(id), this.remindedOn(id)])
      for (const person of progress.people) {
        const { startDate } = person
        if (!startDate || startDate < countedSince || startDate > today || person.path.completed) continue
        if (daysBetween(startDate, today) > newcomerDays) continue
        const next = nextContent(person)
        if (!next?.required) continue
        const lastAt = this.lastAt(person, contentViews(person.path, visits.get(person.id) ?? []))
        const opened = next.day ? person.opensOn.get(next.id) : null
        const since = latest([startDate, opened, lastAt ? this.day(lastAt) : null]) ?? startDate
        const last = reminded.get(person.id)
        if (workdaysWithout(since, today) < 2 || (last !== undefined && last >= since)) continue
        const sent = await this.send(progress.track, person, null, `${today}T12:00:00.000Z`)
        if (sent === true) result.sent += 1
        if (sent === false) result.failed += 1
      }
    }
    return result
  }
}
