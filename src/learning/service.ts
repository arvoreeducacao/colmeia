import { isLeaderOf, type ReportingLines } from '../core/org.js'
import type { Person, Viewer } from '../core/types.js'
import {
  type Answer,
  type Audience,
  builtInTrackTypes,
  captionsFileName,
  defaultEmailPlan,
  defaultTrackTypeId,
  type EmailPlan,
  type EmailStep,
  emailStepsOf,
  type ItemInput,
  isDraft,
  isFree,
  isLesson,
  type Lesson,
  type LessonKind,
  onboardingTypeId,
  type Question,
  type Survey,
  type SurveyQuestion,
  stepsOf,
  type Track,
  type TrackType,
  trackSchema,
  type Unit,
  videoFileName,
} from './content.js'
import { maxEmailsPerPerson, planProblem } from './emails/plan.js'
import { scenarioByKey } from './emails/scenarios.js'
import {
  type AudienceContext,
  allAnswered,
  allConfirmed,
  byTrainingProgress,
  type CheckResult,
  canOpen,
  checkAnswer,
  firstDoneAt,
  hasLessons,
  isRequired,
  type LessonCompletion,
  leaderIds,
  lessonLives,
  lessonOpensOn,
  lessonPoints,
  lessonsOf,
  linkedTrackIds,
  localDate,
  type PathLesson,
  type PathMoment,
  type PublicLesson,
  pointsPerAnswer,
  pointsPerReport,
  privacyLessonIds,
  publicLesson,
  reaches,
  streakDays,
  type TrackOverview,
  type TrackPath,
  type TrainingRecord,
  trackOverview,
  trackPath,
  trainingRecord,
  unitLessons,
  withLinkedTracks,
} from './model.js'
import type {
  LearningPeopleSource,
  LessonFiles,
  OwnBait,
  TimelineWriter,
  TrackEmailSummary,
  TrackEmailsPort,
} from './ports.js'
import type { LearningRepository } from './repository.js'
import { readSurveyValues, type SurveyValues } from './survey/model.js'
import type { SurveyStore } from './survey/store.js'
import type { VideoStore } from './videos.js'
import type { VisitStore } from './visits/store.js'

export type LearningErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'locked'
  | 'not_completed'
  | 'unknown_question'
  | 'wrong_answers'
  | 'not_confirmed'
  | 'unknown_video'
  | 'invalid_steps'
  | 'invalid_audience'
  | 'invalid_plan'
  | 'unknown_type'
  | 'unknown_scenario'
  | 'emails_running'
  | 'empty_track'
  | 'linked_track'
  | 'invalid_survey'
  | 'already_answered'
  | 'too_many_questions'

export class LearningError extends Error {
  constructor(readonly code: LearningErrorCode) {
    super(code)
  }
}

export type LessonPointer = { trackId: string; unitId: string; lessonId: string }

export type OnboardingContent = Pick<
  PathLesson,
  'title' | 'kind' | 'minutes' | 'day' | 'required' | 'opensOn' | 'state'
> & { trackId: string; trackTitle: string; lessonId: string; completedOn: string | null }

export type MyLearning = {
  streakDays: number
  waiting: number
  current: LessonPointer | null
  types: TrackType[]
  tracks: (TrackPath & { completedOn: string | null })[]
  security: SecurityNumbers | null
}

const shownBaits = 8

export type SecurityNumbers = {
  trackId: string
  points: number
  reported: number
  bitten: number
  baits: OwnBait[]
}

export type Contacts = { report: string | null; privacy: string | null }

export type LessonView = {
  track: { id: string; title: string }
  unit: { id: string; title: string; number: number; framing: Unit['framing'] }
  lesson: PublicLesson
  contacts: Contacts
  done: boolean
  lives: number | null
}

export type SurveyAudience = {
  track: Track
  lesson: { id: string; title: string; survey: Survey }
  today: string
  names: Map<string, string>
  reached: { personId: string; openedOn: string | null }[]
}

export type TrackProgress = {
  track: { id: string; title: string }
  people: {
    id: string
    name: string
    startDate: string | null
    path: TrackPath
    completedAt: Map<string, string>
    opensOn: Map<string, string | null>
  }[]
}

export type LessonFile = { kind: 'link'; url: string } | { kind: 'captions'; text: string }

export type LessonDone = {
  track: TrackPath
  trackCompleted: boolean
  streakDays: number
  points: { gained: number; total: number } | null
  next: LessonPointer | null
}

export type TeamTrack = { id: string; title: string; done: number; total: number }

export type TrackContent = {
  id: string
  title: string
  lessons: {
    id: string
    title: string
    unit: string
    questions: Pick<Question, 'id' | 'kind' | 'prompt'>[]
  }[]
}

export type TrackPeople = {
  scope: 'everyone' | 'team'
  track: { id: string; title: string; required: boolean; dueOn: string | null; hasPrivacy: boolean }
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
  dueOn: string | null
  audience: Audience
  emailPlan: EmailPlan
  hasLessons: boolean
  locked: boolean
  units: { id: string; title: string; steps: (SettingsLesson | EmailStep)[] }[]
}

export type TrackDetails = {
  title: string
  type: string
  required: boolean
  dueOn?: string | null
  audience: Audience
}

export type BuildItem = {
  id: string
  kind: LessonKind
  title: string
  detail: string | null
  url: string | null
  file: string | null
  minutes: number | null
  day: number | null
  required: boolean
  linkedTrackId: string | null
  questions: SurveyQuestion[]
}

export type TrackBuild = TrackDetails & {
  id: string
  dueOn: string | null
  draft: boolean
  uploads: boolean
  people: number
  items: BuildItem[]
  linkable: { id: string; title: string }[]
}

export type SettingsInput = {
  title: string
  type?: string
  required: boolean
  dueOn?: string | null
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

export const contentUnitId = 'content'
export const contentUnitTitle = 'Conteúdos'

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

const buildItem = (lesson: Lesson): BuildItem => ({
  id: lesson.id,
  kind: lesson.kind,
  title: lesson.title,
  detail: lesson.tip,
  url: lesson.video?.url ?? lesson.material?.url ?? null,
  file: lesson.video?.file ?? null,
  minutes: lesson.video?.minutes ?? null,
  day: lesson.day ?? null,
  required: isRequired(lesson),
  linkedTrackId: lesson.linkedTrackId ?? null,
  questions: lesson.survey?.questions ?? [],
})

function lessonOf(
  lessonId: string,
  input: ItemInput,
  linked: Track | undefined,
  newId: () => string,
): Lesson {
  const base = {
    id: lessonId,
    questions: [],
    required: input.required,
    ...(input.day ? { day: input.day } : {}),
  }
  if (input.kind === 'track') {
    return {
      ...base,
      kind: 'track',
      title: linked?.title ?? input.trackId,
      tip: null,
      linkedTrackId: input.trackId,
    }
  }
  const named = { ...base, title: input.title, tip: input.detail ?? null }
  if (input.kind === 'survey') {
    return {
      ...named,
      kind: 'survey',
      survey: { questions: input.questions.map((question) => ({ ...question, id: question.id ?? newId() })) },
    }
  }
  if (input.kind === 'material') return { ...named, kind: 'material', material: { url: input.url } }
  return {
    ...named,
    kind: 'video',
    video: {
      ...(input.file ? { file: input.file } : { url: input.url }),
      minutes: input.minutes,
      materials: [],
      confirmations: [],
    },
  }
}

const withLessons = (track: Track, lessons: Lesson[]): Track => {
  const kept = new Set(lessons.map((lesson) => lesson.id))
  const after = new Map<string | null, EmailStep[]>()
  let anchor: string | null = null
  for (const step of stepsOf(track)) {
    if (!isLesson(step)) after.set(anchor, [...(after.get(anchor) ?? []), step])
    else if (kept.has(step.id)) anchor = step.id
  }
  const steps = [
    ...(after.get(null) ?? []),
    ...lessons.flatMap((lesson) => [lesson, ...(after.get(lesson.id) ?? [])]),
  ]
  return {
    ...track,
    units:
      steps.length === 0
        ? []
        : [{ id: contentUnitId, title: contentUnitTitle, icon: null, framing: 'scam', steps }],
  }
}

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
      videos?: Pick<VideoStore, 'exists'>
      surveys?: SurveyStore
      visits?: VisitStore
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

  private async listTracks(): Promise<Track[]> {
    const tracks = await this.deps.repository.listTracks()
    const titles = new Map(tracks.map((track) => [track.id, track.title]))
    return tracks.map((track) =>
      linkedTrackIds(track).length === 0
        ? track
        : {
            ...track,
            units: track.units.map((unit) => ({
              ...unit,
              steps: unit.steps.map((step) =>
                isLesson(step) && step.linkedTrackId
                  ? { ...step, title: titles.get(step.linkedTrackId) ?? step.title }
                  : step,
              ),
            })),
          },
    )
  }

  private async completions(tracks: readonly Track[], personId?: string): Promise<LessonCompletion[]> {
    return withLinkedTracks(await this.deps.repository.listLessonCompletions(personId), tracks)
  }

  private async assigned(
    viewer: Viewer,
  ): Promise<{ tracks: Track[]; completions: LessonCompletion[]; moment: PathMoment }> {
    const moment: PathMoment = { today: localDate(this.now(), this.deps.timeZone), startDate: null }
    const people = await this.deps.people.listPeople()
    const person = people.find((item) => item.id === viewer.personId)
    if (!person) return { tracks: [], completions: [], moment }
    const context = await this.audienceContext(people)
    const all = await this.listTracks()
    return {
      tracks: all.filter((track) => hasLessons(track) && reaches(person, track, all, context)),
      completions: await this.completions(all, person.id),
      moment: { ...moment, startDate: person.startDate },
    }
  }

  private streak(completions: readonly LessonCompletion[]) {
    const { timeZone } = this.deps
    const dates = new Set(completions.map((item) => localDate(new Date(item.completedAt), timeZone)))
    return streakDays(dates, localDate(this.now(), timeZone))
  }

  private async openLesson(viewer: Viewer, trackId: string, lessonId: string) {
    const { tracks, completions, moment } = await this.assigned(viewer)
    const track = tracks.find((item) => item.id === trackId)
    const unitIndex =
      track?.units.findIndex((unit) => unitLessons(unit).some((lesson) => lesson.id === lessonId)) ?? -1
    if (!track || unitIndex < 0) throw new LearningError('not_found')
    const unit = track.units[unitIndex]
    const lesson = unitLessons(unit).find((item) => item.id === lessonId) as Lesson
    const path = trackPath(track, doneLessons(completions, track.id), moment)
    if (!canOpen(path, lessonId)) throw new LearningError('locked')
    return { track, unit, unitIndex, lesson, completions, tracks, moment }
  }

  async mine(viewer: Viewer): Promise<MyLearning> {
    const { tracks, completions, moment } = await this.assigned(viewer)
    const paths = tracks.map((track) => trackPath(track, doneLessons(completions, track.id), moment))
    const open = paths.filter((path) => !path.completed)
    const first = open.find((path) => path.required) ?? open[0]
    const security = tracks.find((track) => track.id === this.deps.securityTrackId)
    return {
      streakDays: this.streak(completions),
      waiting: open.filter((path) => path.required).length,
      current: first ? nowLesson(first) : null,
      types: await this.types(),
      tracks: paths.map((path) => ({ ...path, completedOn: this.completedOn(path, completions) })),
      security: security ? await this.securityNumbers(viewer.personId, security.id, completions) : null,
    }
  }

  private async securityNumbers(
    personId: string,
    trackId: string,
    completions: readonly LessonCompletion[],
  ): Promise<SecurityNumbers> {
    const baits = (await this.deps.emails?.ownBaits(personId)) ?? []
    const reported = baits.filter((bait) => bait.result === 'reported').length
    return {
      trackId,
      points: lessonPoints(completions, trackId) + reported * pointsPerReport,
      reported,
      bitten: baits.length - reported,
      baits: baits.slice(0, shownBaits),
    }
  }

  private completedOn(path: TrackPath, completions: readonly LessonCompletion[]): string | null {
    if (!path.completed) return null
    const lessons = path.units.flatMap((unit) => unit.lessons)
    const required = lessons.filter((lesson) => lesson.required)
    const lessonIds = new Set((required.length > 0 ? required : lessons).map((lesson) => lesson.id))
    const last = completions
      .filter((item) => item.trackId === path.id && lessonIds.has(item.lessonId))
      .map((item) => item.completedAt)
      .sort()
      .at(-1)
    return last ? localDate(new Date(last), this.deps.timeZone) : null
  }

  async onboardingOf(personIds: readonly string[]): Promise<Map<string, OnboardingContent[]>> {
    if (personIds.length === 0) return new Map()
    const people = await this.deps.people.listPeople()
    const [context, all] = await Promise.all([this.audienceContext(people), this.listTracks()])
    const tracks = all.filter((track) => track.type === onboardingTypeId && hasLessons(track))
    if (tracks.length === 0) return new Map()
    const completions = await this.completions(all, personIds.length === 1 ? personIds[0] : undefined)
    const { timeZone } = this.deps
    const today = localDate(this.now(), timeZone)
    const wanted = new Set(personIds)
    return new Map(
      people
        .filter((person) => wanted.has(person.id))
        .map((person) => {
          const own = completions.filter((item) => item.personId === person.id)
          const contents = tracks
            .filter((track) => reaches(person, track, all, context))
            .flatMap((track) => {
              const done = firstDoneAt(own.filter((item) => item.trackId === track.id))
              const path = trackPath(track, new Set(done.keys()), { today, startDate: person.startDate })
              return path.units
                .flatMap((unit) => unit.lessons)
                .map((lesson): OnboardingContent => {
                  const at = done.get(lesson.id)
                  return {
                    trackId: track.id,
                    trackTitle: track.title,
                    lessonId: lesson.id,
                    title: lesson.title,
                    kind: lesson.kind,
                    minutes: lesson.minutes,
                    day: lesson.day,
                    required: lesson.required,
                    opensOn: lesson.opensOn,
                    state: lesson.state,
                    completedOn: at ? localDate(new Date(at), timeZone) : null,
                  }
                })
            })
          return [person.id, contents] as const
        }),
    )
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
    const { track, unit, unitIndex, lesson, completions } = await this.openLesson(viewer, trackId, lessonId)
    return this.lessonView(track, unit, unitIndex, lesson, doneLessons(completions, trackId).has(lessonId))
  }

  async previewLesson(viewer: Viewer, trackId: string, lessonId: string): Promise<LessonView> {
    this.guard(viewer)
    const track = await this.findTrack(trackId)
    const unitIndex = track.units.findIndex((unit) =>
      unitLessons(unit).some((lesson) => lesson.id === lessonId),
    )
    const unit = track.units[unitIndex]
    const lesson = unit && unitLessons(unit).find((item) => item.id === lessonId)
    if (!unit || !lesson) throw new LearningError('not_found')
    return this.lessonView(track, unit, unitIndex, lesson)
  }

  async content(viewer: Viewer, trackId: string): Promise<TrackContent> {
    this.guard(viewer)
    const track = await this.findTrack(trackId)
    return {
      id: track.id,
      title: track.title,
      lessons: track.units.flatMap((unit) =>
        unitLessons(unit)
          .filter((lesson) => lesson.questions.length > 0)
          .map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            unit: unit.title,
            questions: lesson.questions.map(({ id, kind, prompt }) => ({ id, kind, prompt })),
          })),
      ),
    }
  }

  async preview(viewer: Viewer, trackId: string): Promise<TrackPath> {
    this.guard(viewer)
    return trackPath(await this.findTrack(trackId), new Set())
  }

  private lessonView(track: Track, unit: Unit, unitIndex: number, lesson: Lesson, done = false): LessonView {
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
      done,
      lives: track.id === this.deps.securityTrackId && lesson.questions.length > 0 ? lessonLives : null,
    }
  }

  async file(viewer: Viewer, trackId: string, lessonId: string, name: string): Promise<LessonFile> {
    const lesson = canManageLearning(viewer)
      ? lessonsOf(await this.findTrack(trackId)).find((item) => item.id === lessonId)
      : (await this.openLesson(viewer, trackId, lessonId)).lesson
    if (!lesson) throw new LearningError('not_found')
    const { files } = this.deps
    const { video } = lesson
    if (!files || !video) throw new LearningError('not_found')
    if (name === captionsFileName) {
      if (!video.captions) throw new LearningError('not_found')
      return { kind: 'captions', text: await files.read(video.captions) }
    }
    if (name === videoFileName && video.file) return { kind: 'link', url: await files.link(video.file) }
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
    survey: SurveyValues = {},
    firstTry = 0,
  ): Promise<LessonDone> {
    return this.serial(viewer.personId, async () => {
      const { track, lesson, completions, tracks, moment } = await this.openLesson(viewer, trackId, lessonId)
      if (lesson.kind === 'track') throw new LearningError('linked_track')
      if (!allAnswered(lesson, new Map(Object.entries(answers)))) throw new LearningError('wrong_answers')
      if (!allConfirmed(lesson, confirmed)) throw new LearningError('not_confirmed')
      const { repository, timeline } = this.deps
      const completion: LessonCompletion = {
        personId: viewer.personId,
        trackId: track.id,
        lessonId: lesson.id,
        completedAt: this.now().toISOString(),
        firstTry: Math.min(firstTry, lesson.questions.length),
      }
      await this.saveSurvey(lesson, completion, survey, completions)
      await repository.addLessonCompletion(completion)
      const all = withLinkedTracks([...completions, completion], tracks)
      const pathOf = (item: Track, items: readonly LessonCompletion[]) =>
        trackPath(item, doneLessons(items, item.id), moment)
      const wasCompleted = pathOf(track, completions).completed
      const path = pathOf(track, all)
      const parents = tracks.filter((item) => linkedTrackIds(item).includes(track.id))
      for (const finished of [track, ...parents].filter((item) => pathOf(item, all).completed)) {
        const record = await repository.addTrackCompletion({
          id: this.newId(),
          personId: viewer.personId,
          trackId: finished.id,
          completedAt: completion.completedAt,
        })
        await timeline.appendEvent({
          id: record.id,
          personId: viewer.personId,
          type: 'track_completed',
          occurredAt: record.completedAt,
          source: 'learning',
          tier: 'general',
          summary: `Concluiu a trilha ${finished.title}`,
          ref: `learning:track:${finished.id}`,
        })
      }
      return {
        track: path,
        trackCompleted: path.completed && !wasCompleted,
        streakDays: this.streak(all),
        points:
          track.id === this.deps.securityTrackId && lesson.questions.length > 0
            ? {
                gained: (completion.firstTry ?? 0) * pointsPerAnswer,
                total: (await this.securityNumbers(viewer.personId, track.id, all)).points,
              }
            : null,
        next: nowLesson(path),
      }
    })
  }

  private async saveSurvey(
    lesson: Lesson,
    completion: LessonCompletion,
    given: SurveyValues,
    completions: readonly LessonCompletion[],
  ): Promise<void> {
    if (!lesson.survey) return
    if (!this.deps.surveys) throw new LearningError('not_found')
    if (doneLessons(completions, completion.trackId).has(lesson.id))
      throw new LearningError('already_answered')
    const values = readSurveyValues(lesson.survey, given)
    if (!values) throw new LearningError('invalid_survey')
    await this.deps.surveys.save({
      personId: completion.personId,
      trackId: completion.trackId,
      lessonId: lesson.id,
      values,
      answeredAt: completion.completedAt,
    })
  }

  async surveyAudience(trackId: string, lessonId: string): Promise<SurveyAudience> {
    const people = await this.deps.people.listPeople()
    const tracks = await this.listTracks()
    const track = tracks.find((item) => item.id === trackId)
    const lesson = track && lessonsOf(track).find((item) => item.id === lessonId)
    if (!track || !lesson?.survey) throw new LearningError('not_found')
    const context = await this.audienceContext(people)
    const today = localDate(this.now(), this.deps.timeZone)
    return {
      track,
      lesson: { id: lesson.id, title: lesson.title, survey: lesson.survey },
      today,
      names: new Map(people.map((person) => [person.id, person.preferredName ?? person.name])),
      reached: people
        .filter((person) => reaches(person, track, tracks, context))
        .map((person) => ({
          personId: person.id,
          openedOn: lessonOpensOn(track, lesson, person.startDate),
        }))
        .filter((person) => person.openedOn === null || person.openedOn <= today),
    }
  }

  async progress(trackId: string, personId?: string): Promise<TrackProgress> {
    const people = await this.deps.people.listPeople()
    const tracks = await this.listTracks()
    const track = tracks.find((item) => item.id === trackId)
    if (!track) throw new LearningError('not_found')
    const context = await this.audienceContext(people)
    const byPerson = new Map<string, LessonCompletion[]>()
    for (const item of await this.completions(tracks, personId)) {
      if (item.trackId !== track.id) continue
      byPerson.set(item.personId, [...(byPerson.get(item.personId) ?? []), item])
    }
    const today = localDate(this.now(), this.deps.timeZone)
    return {
      track: { id: track.id, title: track.title },
      people: people
        .filter((person) => personId === undefined || person.id === personId)
        .filter((person) => reaches(person, track, tracks, context))
        .map((person) => {
          const completedAt = firstDoneAt(byPerson.get(person.id) ?? [])
          return {
            id: person.id,
            name: person.preferredName ?? person.name,
            startDate: person.startDate,
            path: trackPath(track, new Set(completedAt.keys()), { today, startDate: person.startDate }),
            completedAt,
            opensOn: new Map(
              lessonsOf(track).map((lesson) => [lesson.id, lessonOpensOn(track, lesson, person.startDate)]),
            ),
          }
        }),
    }
  }

  private async openedBy(tracks: readonly Track[]): Promise<Map<string, Set<string>>> {
    const opened = new Map<string, Set<string>>()
    const add = (trackId: string, personId: string) =>
      opened.set(trackId, (opened.get(trackId) ?? new Set<string>()).add(personId))
    const visits = (await this.deps.visits?.totals()) ?? []
    for (const visit of visits) add(visit.trackId, visit.personId)
    const direct = new Map([...opened].map(([id, people]) => [id, [...people]]))
    for (const track of tracks)
      for (const linked of linkedTrackIds(track))
        for (const personId of direct.get(linked) ?? []) add(track.id, personId)
    return opened
  }

  async catalog(): Promise<{ id: string; title: string; type: string }[]> {
    return (await this.deps.repository.listTracks())
      .filter((track) => !isDraft(track))
      .map((track) => ({ id: track.id, title: track.title, type: track.type }))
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
    const tracks = await this.listTracks()
    const openedBy = await this.openedBy(tracks)
    const doneByPerson = new Map<string, Set<string>>()
    for (const item of await this.completions(tracks)) {
      const key = `${item.personId}:${item.trackId}`
      const done = doneByPerson.get(key) ?? new Set<string>()
      done.add(item.lessonId)
      doneByPerson.set(key, done)
    }
    return Promise.all(
      tracks.map(async (track) => {
        const audienceIds = people
          .filter((person) => reaches(person, track, tracks, context))
          .map((person) => person.id)
        const doneInTrack = new Map(
          audienceIds.map((id) => [id, doneByPerson.get(`${id}:${track.id}`) ?? new Set<string>()]),
        )
        return {
          ...trackOverview(track, audienceIds, doneInTrack, openedBy.get(track.id)),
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
      dueOn: track.dueOn ?? null,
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
      dueOn: input.dueOn === undefined ? track.dueOn : input.dueOn,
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

  async createDraft(viewer: Viewer, input: TrackDetails): Promise<{ id: string }> {
    this.guard(viewer)
    const taken = new Set((await this.deps.repository.listTracks()).map((track) => track.id))
    const track: Track = {
      ...input,
      id: this.freeId(slugOf(input.title) || 'trilha', taken.add('new')),
      emailPlan: defaultEmailPlan,
      order: 'free',
      status: 'draft',
      units: [],
    }
    await this.store(track, undefined)
    return { id: track.id }
  }

  async build(viewer: Viewer, trackId: string): Promise<TrackBuild> {
    this.guard(viewer)
    const tracks = await this.listTracks()
    const track = this.buildable(tracks, trackId)
    const people = await this.deps.people.listPeople()
    const context = await this.audienceContext(people)
    const published = { ...track, status: 'published' as const }
    return {
      id: track.id,
      title: track.title,
      type: track.type,
      required: track.required,
      dueOn: track.dueOn ?? null,
      audience: track.audience,
      draft: isDraft(track),
      uploads: this.deps.videos !== undefined && viewer.roles.includes('people_team'),
      people: people.filter((person) => reaches(person, published, tracks, context)).length,
      items: lessonsOf(track).map(buildItem),
      linkable: tracks
        .filter((item) => this.canLink(track, item))
        .map((item) => ({ id: item.id, title: item.title })),
    }
  }

  private buildable(tracks: readonly Track[], trackId: string): Track {
    const track = tracks.find((item) => item.id === trackId)
    if (!track || !isFree(track)) throw new LearningError('not_found')
    return track
  }

  private canLink(track: Track, other: Track): boolean {
    return (
      other.id !== track.id &&
      !isDraft(other) &&
      hasLessons(other) &&
      linkedTrackIds(other).length === 0 &&
      !linkedTrackIds(track).includes(other.id)
    )
  }

  private change(
    viewer: Viewer,
    trackId: string,
    apply: (track: Track, tracks: Track[]) => Track,
  ): Promise<TrackBuild> {
    this.guard(viewer)
    return this.serial(`track:${trackId}`, async () => {
      const tracks = await this.listTracks()
      const track = this.buildable(tracks, trackId)
      await this.store(apply(track, tracks), track)
      return this.build(viewer, trackId)
    })
  }

  private changeLessons(
    viewer: Viewer,
    trackId: string,
    apply: (lessons: Lesson[], track: Track, tracks: Track[]) => Lesson[],
  ): Promise<TrackBuild> {
    return this.change(viewer, trackId, (track, tracks) => {
      const lessons = apply(lessonsOf(track), track, tracks)
      if (lessons.length === 0 && !isDraft(track)) throw new LearningError('empty_track')
      return withLessons(track, lessons)
    })
  }

  private linkedFor(input: ItemInput, track: Track, tracks: readonly Track[]): Track | undefined {
    if (input.kind !== 'track') return undefined
    const linked = tracks.find((item) => item.id === input.trackId)
    const linkedToThis = tracks.some((item) => linkedTrackIds(item).includes(track.id))
    if (!linked || linkedToThis || !this.canLink(track, linked)) throw new LearningError('linked_track')
    return linked
  }

  async saveDetails(viewer: Viewer, trackId: string, input: TrackDetails): Promise<TrackBuild> {
    return this.change(viewer, trackId, (track) => ({ ...track, ...input }))
  }

  async publish(viewer: Viewer, trackId: string): Promise<TrackBuild> {
    return this.change(viewer, trackId, (track) => {
      if (!hasLessons(track)) throw new LearningError('empty_track')
      return { ...track, status: 'published' }
    })
  }

  private async requireVideo(viewer: Viewer, input: ItemInput): Promise<void> {
    this.guard(viewer)
    if (input.kind !== 'video' || !input.file) return
    if (!(await this.deps.videos?.exists(input.file))) throw new LearningError('unknown_video')
  }

  async addItem(viewer: Viewer, trackId: string, input: ItemInput): Promise<TrackBuild> {
    await this.requireVideo(viewer, input)
    return this.changeLessons(viewer, trackId, (lessons, track, tracks) => [
      ...lessons,
      lessonOf(this.newId(), input, this.linkedFor(input, track, tracks), () => this.newId()),
    ])
  }

  async editItem(viewer: Viewer, trackId: string, itemId: string, input: ItemInput): Promise<TrackBuild> {
    await this.requireVideo(viewer, input)
    return this.changeLessons(viewer, trackId, (lessons, track, tracks) => {
      const current = lessons.find((lesson) => lesson.id === itemId)
      if (!current) throw new LearningError('not_found')
      if (current.kind !== input.kind) throw new LearningError('invalid_steps')
      const others = withLessons(
        track,
        lessons.filter((lesson) => lesson.id !== itemId),
      )
      const next = lessonOf(itemId, input, this.linkedFor(input, others, tracks), () => this.newId())
      return lessons.map((lesson) => (lesson.id === itemId ? next : lesson))
    })
  }

  async moveItem(viewer: Viewer, trackId: string, itemId: string, by: -1 | 1): Promise<TrackBuild> {
    return this.changeLessons(viewer, trackId, (lessons) => {
      const from = lessons.findIndex((lesson) => lesson.id === itemId)
      const lesson = lessons[from]
      if (!lesson) throw new LearningError('not_found')
      const dayOf = (item: Lesson) => item.day ?? 1
      let to = from + by
      while (lessons[to] && dayOf(lessons[to] as Lesson) !== dayOf(lesson)) to += by
      const other = lessons[to]
      if (!other) return lessons
      return lessons.map((item, index) => (index === from ? other : index === to ? lesson : item))
    })
  }

  async removeItem(viewer: Viewer, trackId: string, itemId: string): Promise<TrackBuild> {
    return this.changeLessons(viewer, trackId, (lessons) => {
      if (!lessons.some((lesson) => lesson.id === itemId)) throw new LearningError('not_found')
      return lessons.filter((lesson) => lesson.id !== itemId)
    })
  }

  async discardDraft(viewer: Viewer, trackId: string): Promise<void> {
    this.guard(viewer)
    await this.serial(`track:${trackId}`, async () => {
      if (!isDraft(await this.findTrack(trackId))) throw new LearningError('invalid_steps')
      await this.deps.repository.deleteDraft(trackId)
    })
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
    const track = (await this.listTracks()).find((item) => item.id === trackId)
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
    const tracks = await this.listTracks()
    const completions = await this.completions(tracks)
    return tracks.filter(hasLessons).flatMap((track) => {
      const audience = team.filter((person) => reaches(person, track, tracks, context))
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
    const tracks = await this.listTracks()
    const track = tracks.find((item) => item.id === trackId)
    if (!track) throw new LearningError('not_found')
    const context = await this.audienceContext(people)
    const byPerson = new Map<string, LessonCompletion[]>()
    for (const item of await this.completions(tracks)) {
      if (item.trackId !== track.id) continue
      byPerson.set(item.personId, [...(byPerson.get(item.personId) ?? []), item])
    }
    const opened = scope === 'everyone' ? (await this.openedBy(tracks)).get(track.id) : undefined
    const records = visible
      .filter((person) => reaches(person, track, tracks, context))
      .map((person) =>
        trainingRecord(
          track,
          person,
          byPerson.get(person.id) ?? [],
          this.deps.timeZone,
          opened?.has(person.id),
        ),
      )
      .sort(byTrainingProgress)
    return {
      scope,
      track: {
        id: track.id,
        title: track.title,
        required: track.required,
        dueOn: track.dueOn ?? null,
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
    const completions = await this.completions(await this.listTracks(), person.id)
    const record = trainingRecord(track, person, completions, this.deps.timeZone)
    if (!record.completedOn) throw new LearningError('not_completed')
    return {
      person: { id: person.id, name: person.name, email: person.workEmail },
      track: { id: track.id, title: track.title },
      units: track.units
        .filter((unit) => !isFree(track) && unitLessons(unit).length > 0)
        .map((unit) => ({ title: unit.title, framing: unit.framing })),
      completedOn: record.completedOn,
      organization: this.deps.organization ?? null,
    }
  }
}
