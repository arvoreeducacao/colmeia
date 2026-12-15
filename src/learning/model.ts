import type { Person } from '../core/types.js'
import type { Audience, Exercise, Lesson, LessonKind, Track } from './content.js'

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
      return { id: lesson.id, title: lesson.title, kind: lesson.kind, cases: lesson.exercises.length, state }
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

export type PublicExercise = Omit<Exercise, 'options'> & { options: { id: string; text: string }[] }

export function publicLesson(lesson: Lesson): Omit<Lesson, 'exercises'> & { exercises: PublicExercise[] } {
  return {
    ...lesson,
    exercises: lesson.exercises.map((exercise) => ({
      ...exercise,
      options: exercise.options.map((option) => ({ id: option.id, text: option.text })),
    })),
  }
}

export type CheckResult = { correct: boolean; feedback: string | null; rightOptionIds: string[] }

export function checkAnswer(exercise: Exercise, optionId: string): CheckResult | undefined {
  const option = exercise.options.find((item) => item.id === optionId)
  if (!option) return undefined
  return {
    correct: option.correct,
    feedback: option.feedback,
    rightOptionIds: exercise.options.filter((item) => item.correct).map((item) => item.id),
  }
}

export function allAnswered(lesson: Lesson, answers: ReadonlyMap<string, string>): boolean {
  return lesson.exercises.every((exercise) => {
    const optionId = answers.get(exercise.id)
    return optionId !== undefined && checkAnswer(exercise, optionId)?.correct === true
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
  return {
    id: track.id,
    title: track.title,
    required: track.required,
    audience: track.audience.kind,
    people: audienceIds.length,
    progress: percent(doneIn(allIds), audienceIds.length * allIds.length),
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
          cases: lesson.exercises.length,
        })),
      }
    }),
  }
}
