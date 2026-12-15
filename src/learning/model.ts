import type { Person } from '../core/types.js'
import type { Answer, Audience, Lesson, LessonKind, Question, Track } from './content.js'

export type LessonCompletion = { personId: string; trackId: string; lessonId: string; completedAt: string }

export type LessonState = 'done' | 'now' | 'locked'

export type PathLesson = { id: string; title: string; kind: LessonKind; cases: number; state: LessonState }

export type TrackPath = {
  id: string
  title: string
  required: boolean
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

export function inAudience(person: Person, audience: Audience, leaders: ReadonlySet<string>): boolean {
  if (!learning.has(person.status)) return false
  if (audience.kind === 'everyone') return true
  if (audience.kind === 'positions')
    return person.positionId !== null && audience.positionIds.includes(person.positionId)
  if (audience.kind === 'teams') return person.teamId !== null && audience.teamIds.includes(person.teamId)
  return leaders.has(person.id)
}

export function lessonsOf(track: Track): Lesson[] {
  return track.units.flatMap((unit) => unit.lessons)
}

export function trackPath(track: Track, doneLessonIds: ReadonlySet<string>): TrackPath {
  let nowGiven = false
  const units = track.units.map((unit) => ({
    id: unit.id,
    title: unit.title,
    icon: unit.icon,
    lessons: unit.lessons.map((lesson): PathLesson => {
      let state: LessonState = 'locked'
      if (doneLessonIds.has(lesson.id)) state = 'done'
      else if (!nowGiven) {
        state = 'now'
        nowGiven = true
      }
      return { id: lesson.id, title: lesson.title, kind: lesson.kind, cases: lesson.questions.length, state }
    }),
  }))
  const all = lessonsOf(track)
  const done = all.filter((lesson) => doneLessonIds.has(lesson.id)).length
  return {
    id: track.id,
    title: track.title,
    required: track.required,
    done,
    total: all.length,
    completed: done === all.length,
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

export function publicLesson(lesson: Lesson): Omit<Lesson, 'questions'> & { questions: PublicQuestion[] } {
  return { ...lesson, questions: lesson.questions.map(publicQuestion) }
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

export function streakDays(activeDates: ReadonlySet<string>, today: string): number {
  const step = (date: string, days: number) => {
    const value = new Date(`${date}T12:00:00Z`)
    value.setUTCDate(value.getUTCDate() + days)
    return value.toISOString().slice(0, 10)
  }
  let day = activeDates.has(today) ? today : step(today, -1)
  let count = 0
  while (activeDates.has(day)) {
    count += 1
    day = step(day, -1)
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

export type TrackOverview = {
  id: string
  title: string
  required: boolean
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
  }[]
}

const percent = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((100 * part) / whole))

export function trackOverview(
  track: Track,
  audienceIds: readonly string[],
  doneByPerson: ReadonlyMap<string, ReadonlySet<string>>,
): TrackOverview {
  const doneIn = (lessonIds: readonly string[]) =>
    audienceIds.reduce((sum, personId) => {
      const done = doneByPerson.get(personId)
      return sum + (done ? lessonIds.filter((lessonId) => done.has(lessonId)).length : 0)
    }, 0)
  const allIds = lessonsOf(track).map((lesson) => lesson.id)
  const stages: Record<TrainingStage, number> = { done: 0, in_progress: 0, not_started: 0 }
  for (const personId of audienceIds) {
    const done = doneByPerson.get(personId)
    const count = done ? allIds.filter((lessonId) => done.has(lessonId)).length : 0
    stages[stageOf(count, allIds.length)] += 1
  }
  return {
    id: track.id,
    title: track.title,
    required: track.required,
    audience: track.audience.kind,
    people: audienceIds.length,
    progress: percent(doneIn(allIds), audienceIds.length * allIds.length),
    stages,
    units: track.units.map((unit) => {
      const unitIds = unit.lessons.map((lesson) => lesson.id)
      return {
        id: unit.id,
        title: unit.title,
        icon: unit.icon,
        progress: percent(doneIn(unitIds), audienceIds.length * unitIds.length),
        lessons: unit.lessons.map((lesson) => ({
          id: lesson.id,
          title: lesson.title,
          kind: lesson.kind,
          cases: lesson.questions.length,
        })),
      }
    }),
  }
}

export type TrainingStage = 'done' | 'in_progress' | 'not_started'

function stageOf(done: number, total: number): TrainingStage {
  if (total > 0 && done === total) return 'done'
  return done > 0 ? 'in_progress' : 'not_started'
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

function firstDoneAt(completions: readonly LessonCompletion[]): Map<string, string> {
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
    .flatMap((unit) => unit.lessons.map((lesson) => lesson.id))
}

export function trainingRecord(
  track: Track,
  person: Person,
  completions: readonly LessonCompletion[],
  timeZone: string,
): TrainingRecord {
  const lessonIds = lessonsOf(track).map((lesson) => lesson.id)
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
    stage: stageOf(done, lessonIds.length),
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
