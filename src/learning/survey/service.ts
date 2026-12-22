import type { AgentActionLog } from '../../agents/actions.js'
import type { ModelGateway } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import { localDate } from '../model.js'
import { LearningError, type LearningService } from '../service.js'
import type { SurveyReport, SurveyThemes } from './model.js'
import { minThemeAnswers, openAnswers, readThemes } from './reader.js'
import type { SurveyStore } from './store.js'

export type SurveyReminders = { sent: number; failed: number }

const reminderText = (name: string, title: string, url: string) =>
  `Oi, ${name}! Falta a sua resposta na pesquisa "${title}". Leva poucos minutos: <${url}|responder na Colmeia>.`

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export class SurveyService {
  constructor(
    private readonly deps: {
      learning: LearningService
      store: SurveyStore
      gateway?: ModelGateway
      actions?: AgentActionLog
      notify?: (personId: string, text: string) => Promise<boolean>
      baseUrl: string
      timeZone: string
      now?: () => Date
    },
  ) {}

  private guard(viewer: Viewer) {
    if (!viewer.roles.includes('people_team')) throw new LearningError('forbidden')
  }

  private day(at: string) {
    return localDate(new Date(at), this.deps.timeZone)
  }

  private async pending(trackId: string, lessonId: string) {
    const { learning, store } = this.deps
    const lesson = { trackId, lessonId }
    const audience = await learning.surveyAudience(trackId, lessonId)
    const [answered, reminders] = await Promise.all([store.answered(lesson), store.reminders(lesson)])
    const reminded = new Map(reminders.map((item) => [item.personId, this.day(item.sentAt)]))
    return {
      audience,
      pending: audience.reached
        .filter((person) => !answered.has(person.personId))
        .map((person) => ({
          ...person,
          name: audience.names.get(person.personId) ?? '',
          remindedOn: reminded.get(person.personId) ?? null,
        }))
        .sort(
          (left, right) =>
            (left.openedOn ?? '').localeCompare(right.openedOn ?? '') ||
            left.name.localeCompare(right.name, 'pt-BR'),
        ),
    }
  }

  async report(viewer: Viewer, trackId: string, lessonId: string): Promise<SurveyReport> {
    this.guard(viewer)
    const { audience, pending } = await this.pending(trackId, lessonId)
    const answers = await this.deps.store.answers(
      { personId: viewer.personId, purpose: 'onboarding_survey_report' },
      { trackId, lessonId },
    )
    const { track, lesson, names } = audience
    return {
      track: { id: track.id, title: track.title },
      lesson: { id: lesson.id, title: lesson.title },
      questions: lesson.survey.questions,
      answers: answers.map((answer) => ({
        personId: answer.personId,
        name: names.get(answer.personId) ?? '',
        answeredOn: this.day(answer.answeredAt),
        values: answer.values,
      })),
      pending,
    }
  }

  async themes(viewer: Viewer, trackId: string, lessonId: string): Promise<SurveyThemes> {
    this.guard(viewer)
    const { learning, store, gateway, actions } = this.deps
    const lesson = { trackId, lessonId }
    const { survey } = (await learning.surveyAudience(trackId, lessonId)).lesson
    const answered = (await store.answered(lesson)).size
    const reader = { agent: 'onboarding_survey', purpose: 'onboarding_survey_themes' }
    const stored = await store.themes(reader, lesson)
    if (stored?.count === answered) return { answers: answered, themes: stored.themes }
    const texts = openAnswers(survey, await store.answers(reader, lesson))
    if (texts.length < minThemeAnswers || !gateway || !actions) return { answers: answered, themes: [] }
    const themes = await readThemes(gateway, actions, `survey:${trackId}:${lessonId}`, texts)
    await store.saveThemes(lesson, { count: answered, themes })
    return { answers: answered, themes }
  }

  async remind(viewer: Viewer, trackId: string, lessonId: string): Promise<SurveyReminders> {
    this.guard(viewer)
    const { audience, pending } = await this.pending(trackId, lessonId)
    const base = this.deps.baseUrl.replace(/\/$/, '')
    const url = `${base}/me/tracks/${encodeURIComponent(trackId)}/lessons/${encodeURIComponent(lessonId)}`
    const result: SurveyReminders = { sent: 0, failed: 0 }
    for (const person of pending) {
      if (person.remindedOn === audience.today) continue
      const text = reminderText(firstName(person.name), audience.lesson.title, url)
      const sent = await this.deps.notify?.(person.personId, text).catch(() => false)
      if (!sent) {
        result.failed += 1
        continue
      }
      result.sent += 1
      await this.deps.store.addReminder(
        {
          personId: person.personId,
          trackId,
          lessonId,
          sentAt: (this.deps.now?.() ?? new Date()).toISOString(),
        },
        viewer.personId,
      )
    }
    return result
  }
}
