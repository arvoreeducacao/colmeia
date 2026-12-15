import type { Person, Viewer } from '../core/types.js'
import type { Answer, Lesson, Track, Unit } from './content.js'
import {
  allAnswered,
  type CheckResult,
  canOpen,
  checkAnswer,
  inAudience,
  type LessonCompletion,
  leaderIds,
  localDate,
  type PublicQuestion,
  publicLesson,
  streakDays,
  type TrackOverview,
  type TrackPath,
  trackOverview,
  trackPath,
} from './model.js'
import type { LearningPeopleSource, TimelineWriter } from './ports.js'
import type { LearningRepository } from './repository.js'

export type LearningErrorCode = 'forbidden' | 'not_found' | 'locked' | 'unknown_question' | 'wrong_answers'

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
  tracks: TrackPath[]
}

export type Contacts = { report: string | null; privacy: string | null }

export type LessonView = {
  track: { id: string; title: string }
  unit: { id: string; title: string; number: number; framing: Unit['framing'] }
  lesson: Omit<Lesson, 'questions'> & { questions: PublicQuestion[] }
  contacts: Contacts
}

export type LessonDone = {
  track: TrackPath
  trackCompleted: boolean
  streakDays: number
  next: LessonPointer | null
}

const managerRoles = new Set(['people_team', 'admin'])

export function canManageLearning(viewer: Viewer): boolean {
  return viewer.roles.some((role) => managerRoles.has(role))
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

  private async assigned(viewer: Viewer): Promise<{ person: Person | undefined; tracks: Track[] }> {
    const people = await this.deps.people.listPeople()
    const person = people.find((item) => item.id === viewer.personId)
    if (!person) return { person, tracks: [] }
    const leaders = leaderIds(people)
    const tracks = (await this.deps.repository.listTracks()).filter((track) =>
      inAudience(person, track.audience, leaders),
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
      track?.units.findIndex((unit) => unit.lessons.some((lesson) => lesson.id === lessonId)) ?? -1
    if (!track || unitIndex < 0) throw new LearningError('not_found')
    const unit = track.units[unitIndex]
    const lesson = unit.lessons.find((item) => item.id === lessonId) as Lesson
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
      tracks: paths,
    }
  }

  async lesson(viewer: Viewer, trackId: string, lessonId: string): Promise<LessonView> {
    const { track, unit, unitIndex, lesson } = await this.openLesson(viewer, trackId, lessonId)
    return {
      track: { id: track.id, title: track.title },
      unit: { id: unit.id, title: unit.title, number: unitIndex + 1, framing: unit.framing },
      lesson: publicLesson(lesson),
      contacts: this.deps.contacts ?? { report: null, privacy: null },
    }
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
  ): Promise<LessonDone> {
    return this.serial(viewer.personId, async () => {
      const { track, lesson, completions } = await this.openLesson(viewer, trackId, lessonId)
      if (!allAnswered(lesson, new Map(Object.entries(answers)))) throw new LearningError('wrong_answers')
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

  async overview(viewer: Viewer): Promise<TrackOverview[]> {
    this.guard(viewer)
    const people = await this.deps.people.listPeople()
    const leaders = leaderIds(people)
    const doneByPerson = new Map<string, Set<string>>()
    for (const item of await this.deps.repository.listLessonCompletions()) {
      const key = `${item.personId}:${item.trackId}`
      const done = doneByPerson.get(key) ?? new Set<string>()
      done.add(item.lessonId)
      doneByPerson.set(key, done)
    }
    return (await this.deps.repository.listTracks()).map((track) => {
      const audienceIds = people
        .filter((person) => inAudience(person, track.audience, leaders))
        .map((p) => p.id)
      const doneInTrack = new Map(
        audienceIds.map((id) => [id, doneByPerson.get(`${id}:${track.id}`) ?? new Set()]),
      )
      return trackOverview(track, audienceIds, doneInTrack)
    })
  }

  async track(viewer: Viewer, trackId: string): Promise<Track> {
    this.guard(viewer)
    const track = (await this.deps.repository.listTracks()).find((item) => item.id === trackId)
    if (!track) throw new LearningError('not_found')
    return track
  }

  async saveTrack(viewer: Viewer, track: Track): Promise<Track> {
    this.guard(viewer)
    await this.deps.repository.saveTrack(track)
    return track
  }
}
