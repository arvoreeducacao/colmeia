import { isLeaderOf, type ReportingLines } from '../core/org.js'
import type { Person, Viewer } from '../core/types.js'
import {
  type Answer,
  type Audience,
  builtInTrackTypes,
  captionsFileName,
  defaultTrackTypeId,
  type EmailPlan,
  type EmailStep,
  emailStepsOf,
  isLesson,
  type Lesson,
  type LessonKind,
  type Track,
  type TrackType,
  trackSchema,
  type Unit,
  videoFileName,
} from './content.js'
import {
  type AudienceContext,
  allAnswered,
  allConfirmed,
  byTrainingProgress,
  type CheckResult,
  canOpen,
  checkAnswer,
  hasLessons,
  inAudience,
  type LessonCompletion,
  leaderIds,
  localDate,
  type PublicLesson,
  privacyLessonIds,
  publicLesson,
  streakDays,
  type TrackOverview,
  type TrackPath,
  type TrainingRecord,
  trackOverview,
  trackPath,
  trainingRecord,
  unitLessons,
} from './model.js'
import { maxEmailsPerPerson, planProblem } from './phishing/plan.js'
import { scenarioByKey } from './phishing/scenarios.js'
import type {
  LearningPeopleSource,
  LessonFiles,
  TimelineWriter,
  TrackEmailSummary,
  TrackEmailsPort,
} from './ports.js'
import type { LearningRepository } from './repository.js'

export type LearningErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'locked'
  | 'not_completed'
  | 'unknown_question'
  | 'wrong_answers'
  | 'not_confirmed'
  | 'invalid_steps'
  | 'invalid_audience'
  | 'invalid_plan'
  | 'unknown_type'
  | 'unknown_scenario'
  | 'emails_running'

export class LearningError extends Error {
  constructor(readonly code: LearningErrorCode) {
    super(code)
  }
}

export type LessonPointer = { trackId: string; unitId: string; lessonId: string }

export type MyLearning = {
  streakDays: number
  waiting: number
  current: LessonPointer | null
  types: TrackType[]
  tracks: (TrackPath & { completedOn: string | null })[]
}

export type Contacts = { report: string | null; privacy: string | null }

export type LessonView = {
  track: { id: string; title: string }
  unit: { id: string; title: string; number: number; framing: Unit['framing'] }
  lesson: PublicLesson
  contacts: Contacts
}

export type LessonFile = { kind: 'link'; url: string } | { kind: 'captions'; text: string }

export type LessonDone = {
  track: TrackPath
  trackCompleted: boolean
  streakDays: number
  next: LessonPointer | null
}

export type TeamTrack = { id: string; title: string; done: number; total: number }

export type TrackPeople = {
  scope: 'everyone' | 'team'
  track: { id: string; title: string; required: boolean; hasPrivacy: boolean }
  people: TrainingRecord[]
}

export type Certificate = {
  person: { id: string; name: string; email: string }
  track: { id: string; title: string }
  units: { title: string; framing: Unit['framing'] }[]
  completedOn: string
  organization: string | null
}

export type TrackEmails = TrackEmailSummary & { steps: number; plan: EmailPlan }

export type ManagedTrack = TrackOverview & { hasLessons: boolean; emails: TrackEmails | null }

export type SettingsLesson = {
  kind: 'lesson'
  id: string
  title: string
  lessonKind: LessonKind
  cases: number
}

export type TrackSettings = {
  id: string
  title: string
  type: string
  required: boolean
  audience: Audience
  emailPlan: EmailPlan
  hasLessons: boolean
  locked: boolean
  units: { id: string; title: string; steps: (SettingsLesson | EmailStep)[] }[]
}

export type SettingsInput = {
  title: string
  type?: string
  required: boolean
  audience: Audience
  emailPlan: EmailPlan
  units: { id: string; steps: ({ kind: 'lesson'; id: string } | EmailStep)[] }[]
}

export type NewTrackInput = {
  title: string
  type?: string
  audience: Audience
  emailPlan: EmailPlan
  steps: EmailStep[]
}

export const emailUnitId = 'emails'
export const emailUnitTitle = 'E-mails'

function slugOf(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
}

function emailShape(track: Track): string {
  return JSON.stringify({
    audience: track.audience,
    emailPlan: track.emailPlan,
    layout: track.units.map((unit) => unit.steps.map((step) => (isLesson(step) ? step.id : step))),
  })
}

const managerRoles = new Set(['people_team', 'admin'])

export function canManageLearning(viewer: Viewer): boolean {
  return viewer.roles.some((role) => managerRoles.has(role))
}

const linesOf = (people: readonly Person[]): ReportingLines =>
  new Map(people.map((person) => [person.id, person.leaderId]))

function nowLesson(path: TrackPath): LessonPointer | null {
  for (const unit of path.units) {
    const lesson = unit.lessons.find((item) => item.state === 'now')
    if (lesson) return { trackId: path.id, unitId: unit.id, lessonId: lesson.id }
  }
  return null
}

function doneLessons(completions: readonly LessonCompletion[], trackId: string): Set<string> {
  return new Set(completions.filter((item) => item.trackId === trackId).map((item) => item.lessonId))
}

export class LearningService {
  private readonly queues = new Map<string, Promise<unknown>>()

  constructor(
    private readonly deps: {
      repository: LearningRepository
      people: LearningPeopleSource
      timeline: TimelineWriter
      timeZone: string
      contacts?: Contacts
      organization?: string
      securityTrackId?: string
      emails?: TrackEmailsPort
      files?: LessonFiles
      now?: () => Date
      newId?: () => string
    },
  ) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))()
  }

  private newId() {
    return (this.deps.newId ?? (() => crypto.randomUUID()))()
  }

  private serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const next = previous.then(work, work)
    const settled = next.catch(() => undefined)
    this.queues.set(key, settled)
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key)
    })
    return next
  }

  private guard(viewer: Viewer) {
    if (!canManageLearning(viewer)) throw new LearningError('forbidden')
  }

  private async audienceContext(people: readonly Person[]): Promise<AudienceContext> {
    const trackId = this.deps.securityTrackId
    const trained = trackId
      ? new Set((await this.deps.repository.listTrackCompletions(trackId)).map((item) => item.personId))
      : new Set<string>()
    return { leaders: leaderIds(people), trained }
  }

  private async assigned(viewer: Viewer): Promise<{ person: Person | undefined; tracks: Track[] }> {
    const people = await this.deps.people.listPeople()
    const person = people.find((item) => item.id === viewer.personId)
    if (!person) return { person, tracks: [] }
    const context = await this.audienceContext(people)
    const tracks = (await this.deps.repository.listTracks()).filter(
      (track) => hasLessons(track) && inAudience(person, track.audience, context),
    )
    return { person, tracks }
  }

  private streak(completions: readonly LessonCompletion[]) {
    const { timeZone } = this.deps
    const dates = new Set(completions.map((item) => localDate(new Date(item.completedAt), timeZone)))
    return streakDays(dates, localDate(this.now(), timeZone))
  }

  private async openLesson(viewer: Viewer, trackId: string, lessonId: string) {
    const { tracks } = await this.assigned(viewer)
    const track = tracks.find((item) => item.id === trackId)
    const unitIndex =
      track?.units.findIndex((unit) => unitLessons(unit).some((lesson) => lesson.id === lessonId)) ?? -1
    if (!track || unitIndex < 0) throw new LearningError('not_found')
    const unit = track.units[unitIndex]
    const lesson = unitLessons(unit).find((item) => item.id === lessonId) as Lesson
    const completions = await this.deps.repository.listLessonCompletions(viewer.personId)
    const path = trackPath(track, doneLessons(completions, track.id))
    if (!canOpen(path, lessonId)) throw new LearningError('locked')
    return { track, unit, unitIndex, lesson, completions }
  }

  async mine(viewer: Viewer): Promise<MyLearning> {
    const { tracks } = await this.assigned(viewer)
    const completions = await this.deps.repository.listLessonCompletions(viewer.personId)
    const paths = tracks.map((track) => trackPath(track, doneLessons(completions, track.id)))
    const open = paths.filter((path) => !path.completed)
    const first = open.find((path) => path.required) ?? open[0]
    return {
      streakDays: this.streak(completions),
      waiting: open.filter((path) => path.required).length,
      current: first ? nowLesson(first) : null,
      types: await this.types(),
      tracks: paths.map((path) => ({ ...path, completedOn: this.completedOn(path, completions) })),
    }
  }

  private completedOn(path: TrackPath, completions: readonly LessonCompletion[]): string | null {
    if (!path.completed) return null
    const lessonIds = new Set(path.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.id)))
    const last = completions
      .filter((item) => item.trackId === path.id && lessonIds.has(item.lessonId))
      .map((item) => item.completedAt)
      .sort()
      .at(-1)
    return last ? localDate(new Date(last), this.deps.timeZone) : null
  }

  private async types(): Promise<TrackType[]> {
    return [...builtInTrackTypes, ...(await this.deps.repository.listTrackTypes())]
  }

  async trackTypes(viewer: Viewer): Promise<TrackType[]> {
    this.guard(viewer)
    return this.types()
  }

  async createTrackType(viewer: Viewer, input: { name: string }): Promise<TrackType> {
    this.guard(viewer)
    const types = await this.types()
    const name = input.name.replace(/\s+/g, ' ')
    const existing = types.find((type) => type.name.toLowerCase() === name.toLowerCase())
    if (existing) return existing
    const id = this.freeId(slugOf(name) || 'tipo', new Set(types.map((type) => type.id)))
    return this.deps.repository.addTrackType({ id, name }, viewer.personId)
  }

  private freeId(base: string, taken: ReadonlySet<string>): string {
    let id = base
    while (taken.has(id)) {
      const suffix = this.newId()
        .replace(/[^a-z0-9]/gi, '')
        .slice(-6)
        .toLowerCase()
      id = `${base.slice(0, 72)}-${suffix}`
    }
    return id
  }

  async lesson(viewer: Viewer, trackId: string, lessonId: string): Promise<LessonView> {
    const { track, unit, unitIndex, lesson } = await this.openLesson(viewer, trackId, lessonId)
    return {
      track: { id: track.id, title: track.title },
      unit: {
        id: unit.id,
        title: unit.title,
        number: track.units.slice(0, unitIndex + 1).filter((item) => unitLessons(item).length > 0).length,
        framing: unit.framing,
      },
      lesson: publicLesson(lesson),
      contacts: this.deps.contacts ?? { report: null, privacy: null },
    }
  }

  async file(viewer: Viewer, trackId: string, lessonId: string, name: string): Promise<LessonFile> {
    const { lesson } = await this.openLesson(viewer, trackId, lessonId)
    const { files } = this.deps
    const { video } = lesson
    if (!files || !video) throw new LearningError('not_found')
    if (name === captionsFileName) {
      if (!video.captions) throw new LearningError('not_found')
      return { kind: 'captions', text: await files.read(video.captions) }
    }
    if (name === videoFileName) return { kind: 'link', url: await files.link(video.file) }
    const material = video.materials.find((item) => item.id === name)
    if (!material || !('file' in material)) throw new LearningError('not_found')
    return { kind: 'link', url: await files.link(material.file) }
  }

  async check(
    viewer: Viewer,
    trackId: string,
    lessonId: string,
    input: { questionId: string; answer: Answer },
  ): Promise<CheckResult> {
    const { lesson } = await this.openLesson(viewer, trackId, lessonId)
    const question = lesson.questions.find((item) => item.id === input.questionId)
    if (!question) throw new LearningError('unknown_question')
    return checkAnswer(question, input.answer)
  }

  complete(
    viewer: Viewer,
    trackId: string,
    lessonId: string,
    answers: Record<string, Answer>,
    confirmed: readonly string[] = [],
  ): Promise<LessonDone> {
    return this.serial(viewer.personId, async () => {
      const { track, lesson, completions } = await this.openLesson(viewer, trackId, lessonId)
      if (!allAnswered(lesson, new Map(Object.entries(answers)))) throw new LearningError('wrong_answers')
      if (!allConfirmed(lesson, confirmed)) throw new LearningError('not_confirmed')
      const { repository, timeline } = this.deps
      const completion: LessonCompletion = {
        personId: viewer.personId,
        trackId: track.id,
        lessonId: lesson.id,
        completedAt: this.now().toISOString(),
      }
      await repository.addLessonCompletion(completion)
      const all = [...completions, completion]
      const wasCompleted = trackPath(track, doneLessons(completions, track.id)).completed
      const path = trackPath(track, doneLessons(all, track.id))
      if (path.completed) {
        const record = await repository.addTrackCompletion({
          id: this.newId(),
          personId: viewer.personId,
          trackId: track.id,
          completedAt: completion.completedAt,
        })
        await timeline.appendEvent({
          id: record.id,
          personId: viewer.personId,
          type: 'track_completed',
          occurredAt: record.completedAt,
          source: 'learning',
          tier: 'general',
          summary: `Concluiu a trilha ${track.title}`,
          ref: `learning:track:${track.id}`,
        })
      }
      return {
        track: path,
        trackCompleted: path.completed && !wasCompleted,
        streakDays: this.streak(all),
        next: nowLesson(path),
      }
    })
  }

  async catalog(): Promise<{ id: string; title: string }[]> {
    return (await this.deps.repository.listTracks()).map((track) => ({ id: track.id, title: track.title }))
  }

  async positionTracks(): Promise<Map<string, { id: string; title: string }[]>> {
    const byPosition = new Map<string, { id: string; title: string }[]>()
    for (const { id, title, audience } of await this.deps.repository.listTracks()) {
      if (audience.kind !== 'positions') continue
      for (const positionId of audience.positionIds)
        byPosition.set(positionId, [...(byPosition.get(positionId) ?? []), { id, title }])
    }
    return byPosition
  }

  async overview(viewer: Viewer): Promise<ManagedTrack[]> {
    this.guard(viewer)
    const people = await this.deps.people.listPeople()
    const context = await this.audienceContext(people)
    const doneByPerson = new Map<string, Set<string>>()
    for (const item of await this.deps.repository.listLessonCompletions()) {
      const key = `${item.personId}:${item.trackId}`
      const done = doneByPerson.get(key) ?? new Set<string>()
      done.add(item.lessonId)
      doneByPerson.set(key, done)
    }
    const tracks = await this.deps.repository.listTracks()
    return Promise.all(
      tracks.map(async (track) => {
        const audienceIds = people
          .filter((person) => inAudience(person, track.audience, context))
          .map((p) => p.id)
        const doneInTrack = new Map(
          audienceIds.map((id) => [id, doneByPerson.get(`${id}:${track.id}`) ?? new Set<string>()]),
        )
        return {
          ...trackOverview(track, audienceIds, doneInTrack),
          hasLessons: hasLessons(track),
          emails: await this.emailsOf(track),
        }
      }),
    )
  }

  private async emailsOf(track: Track): Promise<TrackEmails | null> {
    const steps = emailStepsOf(track).length
    if (steps === 0) return null
    const summary: TrackEmailSummary = this.deps.emails
      ? await this.deps.emails.summary(track.id)
      : {
          status: 'idle',
          round: 0,
          startedAt: null,
          nextSendAt: null,
          nextRoundAt: null,
          funnel: { planned: 0, sent: 0, clicked: 0, submitted: 0, reported: 0 },
        }
    return { ...summary, steps, plan: track.emailPlan }
  }

  async settings(viewer: Viewer, trackId: string): Promise<TrackSettings> {
    this.guard(viewer)
    const track = await this.findTrack(trackId)
    return {
      id: track.id,
      title: track.title,
      type: track.type,
      required: track.required,
      audience: track.audience,
      emailPlan: track.emailPlan,
      hasLessons: hasLessons(track),
      locked: await this.locked(track.id),
      units: track.units.map((unit) => ({
        id: unit.id,
        title: unit.title,
        steps: unit.steps.map((step) =>
          isLesson(step)
            ? {
                kind: 'lesson' as const,
                id: step.id,
                title: step.title,
                lessonKind: step.kind,
                cases: step.questions.length,
              }
            : step,
        ),
      })),
    }
  }

  private async locked(trackId: string): Promise<boolean> {
    return (await this.deps.emails?.locked(trackId)) ?? false
  }

  private validated(track: Track): Track {
    const parsed = trackSchema.safeParse(track)
    if (!parsed.success) throw new LearningError('invalid_steps')
    const result = parsed.data
    const emails = emailStepsOf(result)
    for (const step of emails) {
      if (step.email.type === 'bait' && step.email.scenarioKeys.some((key) => !scenarioByKey(key)))
        throw new LearningError('unknown_scenario')
    }
    if (result.audience.kind === 'security_trained' && result.id === this.deps.securityTrackId)
      throw new LearningError('invalid_audience')
    if (emails.length > 0) {
      const problem = planProblem({
        ...result.emailPlan,
        emailsPerPerson: Math.min(emails.length, maxEmailsPerPerson),
      })
      if (problem) throw new LearningError('invalid_plan')
    }
    return result
  }

  private async store(track: Track, previous: Track | undefined): Promise<Track> {
    const next = this.validated(track)
    if (!(await this.types()).some((type) => type.id === next.type)) throw new LearningError('unknown_type')
    if (previous && emailShape(previous) !== emailShape(next) && (await this.locked(previous.id)))
      throw new LearningError('emails_running')
    await this.deps.repository.saveTrack(next)
    return next
  }

  async saveSettings(viewer: Viewer, trackId: string, input: SettingsInput): Promise<Track> {
    this.guard(viewer)
    const track = await this.findTrack(trackId)
    if (input.units.length !== track.units.length) throw new LearningError('invalid_steps')
    const units = track.units.map((unit, index) => {
      const given = input.units[index]
      if (!given || given.id !== unit.id) throw new LearningError('invalid_steps')
      const lessons = new Map(unitLessons(unit).map((lesson) => [lesson.id, lesson]))
      const order = given.steps.filter((step) => step.kind === 'lesson').map((step) => step.id)
      if (order.join('\n') !== [...lessons.keys()].join('\n')) throw new LearningError('invalid_steps')
      const steps = given.steps.map((step) =>
        step.kind === 'lesson' ? (lessons.get(step.id) as Lesson) : step,
      )
      return { ...unit, steps }
    })
    const next: Track = {
      ...track,
      title: input.title,
      type: input.type ?? track.type,
      required: hasLessons(track) ? input.required : false,
      audience: input.audience,
      emailPlan: input.emailPlan,
      units,
    }
    return this.store(next, track)
  }

  async createTrack(viewer: Viewer, input: NewTrackInput): Promise<Track> {
    this.guard(viewer)
    const existing = new Set((await this.deps.repository.listTracks()).map((track) => track.id))
    const id = this.freeId(slugOf(input.title) || 'trilha', existing.add('new'))
    const track: Track = {
      id,
      title: input.title,
      type: input.type ?? defaultTrackTypeId,
      required: false,
      audience: input.audience,
      emailPlan: input.emailPlan,
      units: [
        {
          id: emailUnitId,
          title: emailUnitTitle,
          icon: 'envelope-simple',
          framing: 'scam',
          steps: input.steps,
        },
      ],
    }
    return this.store(track, undefined)
  }

  async track(viewer: Viewer, trackId: string): Promise<Track> {
    this.guard(viewer)
    return this.findTrack(trackId)
  }

  async saveTrack(viewer: Viewer, track: Track): Promise<Track> {
    this.guard(viewer)
    const previous = (await this.deps.repository.listTracks()).find((item) => item.id === track.id)
    return this.store(track, previous)
  }

  private async findTrack(trackId: string): Promise<Track> {
    const track = (await this.deps.repository.listTracks()).find((item) => item.id === trackId)
    if (!track) throw new LearningError('not_found')
    return track
  }

  private teamOf(viewer: Viewer, people: readonly Person[]): Person[] {
    const lines = linesOf(people)
    return people.filter((person) => isLeaderOf(viewer.personId, person.id, lines))
  }

  async team(viewer: Viewer): Promise<TeamTrack[]> {
    const people = await this.deps.people.listPeople()
    const team = this.teamOf(viewer, people)
    if (team.length === 0) return []
    const context = await this.audienceContext(people)
    const completions = await this.deps.repository.listLessonCompletions()
    return (await this.deps.repository.listTracks()).filter(hasLessons).flatMap((track) => {
      const audience = team.filter((person) => inAudience(person, track.audience, context))
      if (audience.length === 0) return []
      const records = audience.map((person) => trainingRecord(track, person, completions, this.deps.timeZone))
      return [
        {
          id: track.id,
          title: track.title,
          done: records.filter((record) => record.stage === 'done').length,
          total: records.length,
        },
      ]
    })
  }

  async people(
    viewer: Viewer,
    trackId: string,
    scope: TrackPeople['scope'] = 'everyone',
  ): Promise<TrackPeople> {
    if (scope === 'everyone') this.guard(viewer)
    const people = await this.deps.people.listPeople()
    const visible = scope === 'team' ? this.teamOf(viewer, people) : people
    if (scope === 'team' && visible.length === 0) throw new LearningError('forbidden')
    const track = await this.findTrack(trackId)
    const context = await this.audienceContext(people)
    const byPerson = new Map<string, LessonCompletion[]>()
    for (const item of await this.deps.repository.listLessonCompletions()) {
      if (item.trackId !== track.id) continue
      byPerson.set(item.personId, [...(byPerson.get(item.personId) ?? []), item])
    }
    const records = visible
      .filter((person) => inAudience(person, track.audience, context))
      .map((person) => trainingRecord(track, person, byPerson.get(person.id) ?? [], this.deps.timeZone))
      .sort(byTrainingProgress)
    return {
      scope,
      track: {
        id: track.id,
        title: track.title,
        required: track.required,
        hasPrivacy: privacyLessonIds(track).length > 0,
      },
      people: records,
    }
  }

  async certificate(
    viewer: Viewer,
    trackId: string,
    personId: string = viewer.personId,
  ): Promise<Certificate> {
    const people = await this.deps.people.listPeople()
    if (personId !== viewer.personId && !isLeaderOf(viewer.personId, personId, linesOf(people)))
      this.guard(viewer)
    const track = await this.findTrack(trackId)
    const person = people.find((item) => item.id === personId)
    if (!person) throw new LearningError('not_found')
    const completions = await this.deps.repository.listLessonCompletions(person.id)
    const record = trainingRecord(track, person, completions, this.deps.timeZone)
    if (!record.completedOn) throw new LearningError('not_completed')
    return {
      person: { id: person.id, name: person.name, email: person.workEmail },
      track: { id: track.id, title: track.title },
      units: track.units
        .filter((unit) => unitLessons(unit).length > 0)
        .map((unit) => ({ title: unit.title, framing: unit.framing })),
      completedOn: record.completedOn,
      organization: this.deps.organization ?? null,
    }
  }
}
