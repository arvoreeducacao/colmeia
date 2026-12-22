import type { Person } from '../core/types.js'
import {
  type Answer,
  type Audience,
  type EmailStep,
  isDraft,
  isFree,
  isLesson,
  type Lesson,
  type LessonKind,
  type LessonVideo,
  onboardingTypeId,
  type Question,
  type Survey,
  type Track,
  type Unit,
} from './content.js'

export type LessonCompletion = {
  personId: string
  trackId: string
  lessonId: string
  completedAt: string
  firstTry?: number | null
}

export const pointsPerAnswer = 10
export const pointsPerReport = 50
export const lessonLives = 5

export function lessonPoints(completions: readonly LessonCompletion[], trackId: string): number {
  const best = new Map<string, number>()
  for (const item of completions) {
    if (item.trackId !== trackId) continue
    best.set(item.lessonId, Math.max(best.get(item.lessonId) ?? 0, item.firstTry ?? 0))
  }
  return [...best.values()].reduce((sum, count) => sum + count * pointsPerAnswer, 0)
}

export type LessonState = 'done' | 'now' | 'open' | 'locked'

export type PathLesson = {
  id: string
  title: string
  tip: string | null
  kind: LessonKind
  cases: number
  minutes: number | null
  day: number | null
  required: boolean
  linkedTrackId: string | null
  opensOn: string | null
  state: LessonState
}

export type TrackPath = {
  id: string
  title: string
  type: string
  required: boolean
  dueOn: string | null
  order: 'path' | 'free'
  done: number
  total: number
  completed: boolean
  units: { id: string; title: string; icon: string | null; lessons: PathLesson[] }[]
}

const learning = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])

export function leaderIds(people: readonly Person[]): Set<string> {
  const leaders = new Set<string>()
  for (const person of people) {
    if (person.leaderId !== null && person.status !== 'offboarded') leaders.add(person.leaderId)
  }
  return leaders
}

export type AudienceContext = { leaders: ReadonlySet<string>; trained: ReadonlySet<string> }

export function matchesAudience(person: Person, audience: Audience, context: AudienceContext): boolean {
  if (audience.kind === 'everyone') return true
  if (audience.kind === 'positions')
    return person.positionId !== null && audience.positionIds.includes(person.positionId)
  if (audience.kind === 'teams') return person.teamId !== null && audience.teamIds.includes(person.teamId)
  if (audience.kind === 'people') return audience.personIds.includes(person.id)
  if (audience.kind === 'security_trained') return context.trained.has(person.id)
  if (audience.kind === 'newcomers') return person.startDate !== null && person.startDate >= audience.since
  return context.leaders.has(person.id)
}

export function inAudience(person: Person, audience: Audience, context: AudienceContext): boolean {
  return learning.has(person.status) && matchesAudience(person, audience, context)
}

export function unitLessons(unit: Unit): Lesson[] {
  return unit.steps.filter(isLesson)
}

export function lessonsOf(track: Pick<Track, 'units'>): Lesson[] {
  return track.units.flatMap(unitLessons)
}

export function hasLessons(track: Pick<Track, 'units'>): boolean {
  return lessonsOf(track).length > 0
}

export const isRequired = (lesson: Pick<Lesson, 'required'>) => lesson.required !== false

export function countedLessons(track: Pick<Track, 'units'>): Lesson[] {
  const all = lessonsOf(track)
  const required = all.filter(isRequired)
  return required.length > 0 ? required : all
}

export function linkedTrackIds(track: Pick<Track, 'units'>): string[] {
  return lessonsOf(track).flatMap((lesson) => lesson.linkedTrackId ?? [])
}

export function reaches(
  person: Person,
  track: Track,
  tracks: readonly Track[],
  context: AudienceContext,
): boolean {
  if (isDraft(track)) return false
  if (inAudience(person, track.audience, context)) return true
  return tracks.some(
    (parent) =>
      !isDraft(parent) &&
      linkedTrackIds(parent).includes(track.id) &&
      inAudience(person, parent.audience, context),
  )
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function lessonOpensOn(
  track: Pick<Track, 'type' | 'order'>,
  lesson: Pick<Lesson, 'day'>,
  startDate: string | null,
): string | null {
  if (!isFree(track) || track.type !== onboardingTypeId || !lesson.day || !startDate) return null
  return addDays(startDate, lesson.day - 1)
}

export type PathMoment = { today: string; startDate: string | null }

export function trackPath(track: Track, doneLessonIds: ReadonlySet<string>, moment?: PathMoment): TrackPath {
  const free = isFree(track)
  const counted = countedLessons(track)
  const countedIds = new Set(counted.map((lesson) => lesson.id))
  const waits = (lesson: Lesson) => {
    const opensOn = moment ? lessonOpensOn(track, lesson, moment.startDate) : null
    return opensOn !== null && moment !== undefined && opensOn > moment.today ? opensOn : null
  }
  const pending = lessonsOf(track).filter((lesson) => !doneLessonIds.has(lesson.id) && !waits(lesson))
  const now = (free ? pending.find((lesson) => countedIds.has(lesson.id)) : undefined) ?? pending[0]
  const stateOf = (lesson: Lesson): LessonState => {
    if (doneLessonIds.has(lesson.id)) return 'done'
    if (lesson.id === now?.id) return 'now'
    return free && !waits(lesson) ? 'open' : 'locked'
  }
  const units = track.units
    .filter((unit) => unitLessons(unit).length > 0)
    .map((unit) => ({
      id: unit.id,
      title: unit.title,
      icon: unit.icon,
      lessons: unitLessons(unit).map(
        (lesson): PathLesson => ({
          id: lesson.id,
          title: lesson.title,
          tip: lesson.tip ?? null,
          kind: lesson.kind,
          cases: lesson.questions.length,
          minutes: lesson.video?.minutes ?? null,
          day: lesson.day ?? null,
          required: isRequired(lesson),
          linkedTrackId: lesson.linkedTrackId ?? null,
          opensOn: waits(lesson),
          state: stateOf(lesson),
        }),
      ),
    }))
  const done = counted.filter((lesson) => doneLessonIds.has(lesson.id)).length
  return {
    id: track.id,
    title: track.title,
    type: track.type,
    required: track.required,
    dueOn: track.dueOn ?? null,
    order: free ? 'free' : 'path',
    done,
    total: counted.length,
    completed: counted.length > 0 && done === counted.length,
    units,
  }
}

export function canOpen(path: TrackPath, lessonId: string): boolean {
  return path.units.some((unit) =>
    unit.lessons.some((lesson) => lesson.id === lessonId && lesson.state !== 'locked'),
  )
}

const hiddenKeys = new Set(['answer', 'clues', 'clue', 'scam', 'rightTitle', 'wrongTitle'])

function hide(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hide)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key, item]) => !hiddenKeys.has(key) && item !== undefined)
        .map(([key, item]) => [key, hide(item)]),
    )
  }
  return value
}

export type PublicQuestion = { id: string; kind: Question['kind']; prompt: string } & Record<string, unknown>

export function publicQuestion(question: Question): PublicQuestion {
  const visible = hide(question) as PublicQuestion
  return question.kind === 'spot' ? { ...visible, picks: question.answer.length } : visible
}

export type PublicVideo = {
  minutes: number
  captions: boolean
  materials: { id: string; title: string; detail: string | null; url: string | null }[]
  confirmations: LessonVideo['confirmations']
  url: string | null
}

export type PublicLesson = Omit<Lesson, 'questions' | 'video' | 'material' | 'linkedTrackId' | 'survey'> & {
  questions: PublicQuestion[]
  video: PublicVideo | null
  material: { url: string } | null
  linkedTrackId: string | null
  survey: Survey | null
}

function publicVideo(video: LessonVideo): PublicVideo {
  return {
    minutes: video.minutes,
    captions: video.captions !== undefined,
    materials: video.materials.map((material) => ({
      id: material.id,
      title: material.title,
      detail: material.detail ?? null,
      url: 'url' in material ? material.url : null,
    })),
    confirmations: video.confirmations,
    url: video.url ?? null,
  }
}

export function publicLesson(lesson: Lesson): PublicLesson {
  return {
    ...lesson,
    questions: lesson.questions.map(publicQuestion),
    video: lesson.video ? publicVideo(lesson.video) : null,
    material: lesson.material ?? null,
    linkedTrackId: lesson.linkedTrackId ?? null,
    survey: lesson.survey ?? null,
  }
}

const sameSet = (left: readonly string[], right: readonly string[]) =>
  new Set(left).size === new Set(right).size && left.every((value) => right.includes(value))

export function isCorrect(question: Question, answer: Answer): boolean {
  switch (question.kind) {
    case 'judge':
      return answer.verdict === question.answer
    case 'choice':
    case 'chat':
      return answer.option === question.answer
    case 'spot':
      return sameSet(answer.zones, question.answer)
    case 'challenge':
      return sameSet(
        answer.items,
        question.items.filter((item) => item.scam).map((item) => item.id),
      )
  }
}

export type CheckResult = { correct: boolean; question: Question }

export function checkAnswer(question: Question, answer: Answer): CheckResult {
  return { correct: isCorrect(question, answer), question }
}

export function allAnswered(lesson: Lesson, answers: ReadonlyMap<string, Answer>): boolean {
  return lesson.questions.every((question) => {
    const answer = answers.get(question.id)
    return answer !== undefined && isCorrect(question, answer)
  })
}

export function allConfirmed(lesson: Lesson, confirmed: readonly string[]): boolean {
  return (lesson.video?.confirmations ?? []).every((item) => confirmed.includes(item.id))
}

export function streakDays(activeDates: ReadonlySet<string>, today: string): number {
  let day = activeDates.has(today) ? today : addDays(today, -1)
  let count = 0
  while (activeDates.has(day)) {
    count += 1
    day = addDays(day, -1)
  }
  return count
}

export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(at)
}

export type StepSummary =
  | {
      id: string
      title: string
      kind: LessonKind
      cases: number
      minutes: number | null
      day: number | null
      required: boolean
    }
  | {
      id: string
      title: string
      kind: 'email'
      email: { type: 'bait'; scenarioKeys: string[] } | { type: 'plain'; subject: string }
    }

export function emailSummary(step: EmailStep): Extract<StepSummary, { kind: 'email' }> {
  const email =
    step.email.type === 'bait'
      ? { type: 'bait' as const, scenarioKeys: step.email.scenarioKeys }
      : { type: 'plain' as const, subject: step.email.subject }
  return { id: step.id, title: step.title, kind: 'email', email }
}

export function stepSummary(step: Unit['steps'][number]): StepSummary {
  if (!isLesson(step)) return emailSummary(step)
  return {
    id: step.id,
    title: step.title,
    kind: step.kind,
    cases: step.questions.length,
    minutes: step.video?.minutes ?? null,
    day: step.day ?? null,
    required: isRequired(step),
  }
}

export type TrackOverview = {
  id: string
  title: string
  type: string
  required: boolean
  dueOn: string | null
  order: 'path' | 'free'
  draft: boolean
  audience: Audience['kind']
  people: number
  progress: number
  stages: Record<TrainingStage, number>
  units: {
    id: string
    title: string
    icon: string | null
    progress: number
    lessons: { id: string; title: string; kind: LessonKind; cases: number }[]
    steps: StepSummary[]
  }[]
}

const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((100 * part) / whole))

export function trackOverview(
  track: Track,
  audienceIds: readonly string[],
  doneByPerson: ReadonlyMap<string, ReadonlySet<string>>,
  openedBy: ReadonlySet<string> = new Set(),
): TrackOverview {
  const doneIn = (lessonIds: readonly string[]) =>
    audienceIds.reduce((sum, personId) => {
      const done = doneByPerson.get(personId)
      return sum + (done ? lessonIds.filter((lessonId) => done.has(lessonId)).length : 0)
    }, 0)
  const allIds = countedLessons(track).map((lesson) => lesson.id)
  const stages: Record<TrainingStage, number> = { done: 0, in_progress: 0, not_started: 0 }
  for (const personId of audienceIds) {
    const done = doneByPerson.get(personId)
    const count = done ? allIds.filter((lessonId) => done.has(lessonId)).length : 0
    stages[stageOf(count, allIds.length, openedBy.has(personId))] += 1
  }
  return {
    id: track.id,
    title: track.title,
    type: track.type,
    required: track.required,
    dueOn: track.dueOn ?? null,
    order: isFree(track) ? 'free' : 'path',
    draft: isDraft(track),
    audience: track.audience.kind,
    people: audienceIds.length,
    progress: percent(doneIn(allIds), audienceIds.length * allIds.length),
    stages,
    units: track.units.map((unit) => {
      const lessons = unitLessons(unit)
      const unitIds = lessons.map((lesson) => lesson.id)
      return {
        id: unit.id,
        title: unit.title,
        icon: unit.icon,
        progress: percent(doneIn(unitIds), audienceIds.length * unitIds.length),
        lessons: lessons.map((lesson) => ({
          id: lesson.id,
          title: lesson.title,
          kind: lesson.kind,
          cases: lesson.questions.length,
        })),
        steps: unit.steps.map(stepSummary),
      }
    }),
  }
}

export type TrainingStage = 'done' | 'in_progress' | 'not_started'

function stageOf(done: number, total: number, opened = false): TrainingStage {
  if (total > 0 && done === total) return 'done'
  return done > 0 || opened ? 'in_progress' : 'not_started'
}

export type TrainingRecord = {
  personId: string
  name: string
  email: string
  done: number
  total: number
  stage: TrainingStage
  privacyDoneOn: string | null
  completedOn: string | null
}

export function firstDoneAt(completions: readonly LessonCompletion[]): Map<string, string> {
  const first = new Map<string, string>()
  for (const item of completions) {
    const seen = first.get(item.lessonId)
    if (!seen || item.completedAt < seen) first.set(item.lessonId, item.completedAt)
  }
  return first
}

function allDoneAt(lessonIds: readonly string[], first: ReadonlyMap<string, string>): string | null {
  if (lessonIds.length === 0) return null
  let latest: string | null = null
  for (const lessonId of lessonIds) {
    const at = first.get(lessonId)
    if (!at) return null
    if (!latest || at > latest) latest = at
  }
  return latest
}

export function privacyLessonIds(track: Track): string[] {
  return track.units
    .filter((unit) => unit.framing === 'privacy')
    .flatMap((unit) => unitLessons(unit).map((lesson) => lesson.id))
}

export function withLinkedTracks(
  completions: readonly LessonCompletion[],
  tracks: readonly Track[],
): LessonCompletion[] {
  const known = new Map(tracks.map((track) => [track.id, track]))
  const links = tracks.flatMap((track) =>
    lessonsOf(track).flatMap((lesson) => {
      const linked = lesson.linkedTrackId ? known.get(lesson.linkedTrackId) : undefined
      return linked ? [{ trackId: track.id, lessonId: lesson.id, linked }] : []
    }),
  )
  if (links.length === 0) return [...completions]
  const byPerson = new Map<string, LessonCompletion[]>()
  for (const item of completions) {
    const own = byPerson.get(item.personId)
    if (own) own.push(item)
    else byPerson.set(item.personId, [item])
  }
  const derived = [...byPerson].flatMap(([personId, items]) =>
    links.flatMap(({ trackId, lessonId, linked }) => {
      const completedAt = allDoneAt(
        countedLessons(linked).map((lesson) => lesson.id),
        firstDoneAt(items.filter((item) => item.trackId === linked.id)),
      )
      return completedAt ? [{ personId, trackId, lessonId, completedAt }] : []
    }),
  )
  return [...completions, ...derived]
}

export function trainingRecord(
  track: Track,
  person: Person,
  completions: readonly LessonCompletion[],
  timeZone: string,
  opened = false,
): TrainingRecord {
  const lessonIds = countedLessons(track).map((lesson) => lesson.id)
  const first = firstDoneAt(
    completions.filter((item) => item.trackId === track.id && item.personId === person.id),
  )
  const done = lessonIds.filter((lessonId) => first.has(lessonId)).length
  const day = (at: string | null) => (at ? localDate(new Date(at), timeZone) : null)
  return {
    personId: person.id,
    name: person.name,
    email: person.workEmail,
    done,
    total: lessonIds.length,
    stage: stageOf(done, lessonIds.length, opened),
    privacyDoneOn: day(allDoneAt(privacyLessonIds(track), first)),
    completedOn: day(allDoneAt(lessonIds, first)),
  }
}

const stageOrder: Record<TrainingStage, number> = { done: 0, in_progress: 1, not_started: 2 }

export function byTrainingProgress(left: TrainingRecord, right: TrainingRecord): number {
  return (
    stageOrder[left.stage] - stageOrder[right.stage] ||
    (right.completedOn ?? '').localeCompare(left.completedOn ?? '') ||
    right.done - left.done ||
    left.name.localeCompare(right.name, 'pt-BR')
  )
}
