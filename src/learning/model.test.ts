import { describe, expect, it } from 'vitest'
import { trackSchema } from './content.js'
import {
  allAnswered,
  canOpen,
  checkAnswer,
  inAudience,
  leaderIds,
  localDate,
  publicLesson,
  streakDays,
  trackOverview,
  trackPath,
} from './model.js'
import { starterTracks } from './starter-tracks.js'
import { ids, person, sampleTrack } from './testing.js'

describe('learning model', () => {
  it('reaches people by status, position, team and leadership', () => {
    const ana = person(ids.ana, 'Ana Lima', { positionId: ids.sdr, teamId: ids.sales })
    const bruno = person(ids.bruno, 'Bruno Tavares', { leaderId: ids.ana })
    const gone = person(ids.caio, 'Caio Reis', { status: 'offboarded', leaderId: ids.bruno })
    const leaders = leaderIds([ana, bruno, gone])
    expect([...leaders]).toEqual([ids.ana])
    expect(inAudience(ana, { kind: 'everyone' }, leaders)).toBe(true)
    expect(inAudience(gone, { kind: 'everyone' }, leaders)).toBe(false)
    expect(
      inAudience(person(ids.caio, 'Caio Reis', { status: 'candidate_hired' }), { kind: 'everyone' }, leaders),
    ).toBe(false)
    expect(inAudience(ana, { kind: 'positions', positionIds: [ids.sdr] }, leaders)).toBe(true)
    expect(inAudience(bruno, { kind: 'positions', positionIds: [ids.sdr] }, leaders)).toBe(false)
    expect(inAudience(ana, { kind: 'teams', teamIds: [ids.sales] }, leaders)).toBe(true)
    expect(inAudience(bruno, { kind: 'teams', teamIds: [ids.sales] }, leaders)).toBe(false)
    expect(inAudience(ana, { kind: 'leaders' }, leaders)).toBe(true)
    expect(inAudience(bruno, { kind: 'leaders' }, leaders)).toBe(false)
  })

  it('walks the path in order: done lessons, then the one to do now, then locked ones', () => {
    const track = sampleTrack()
    const fresh = trackPath(track, new Set())
    expect(fresh.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.state))).toEqual([
      'now',
      'locked',
      'locked',
    ])
    expect(fresh.units[0].lessons[0]).toMatchObject({ kind: 'judge', cases: 2 })
    const halfway = trackPath(track, new Set(['one']))
    expect(halfway.units.flatMap((unit) => unit.lessons.map((lesson) => lesson.state))).toEqual([
      'done',
      'now',
      'locked',
    ])
    expect(halfway).toMatchObject({ done: 1, total: 3, completed: false })
    expect(canOpen(halfway, 'one')).toBe(true)
    expect(canOpen(halfway, 'two')).toBe(true)
    expect(canOpen(halfway, 'three')).toBe(false)
    expect(trackPath(track, new Set(['one', 'two', 'three']))).toMatchObject({ done: 3, completed: true })
  })

  it('hides the right answers and checks each one', () => {
    const lesson = sampleTrack().units[0].lessons[0]
    const shown = publicLesson(lesson)
    expect(shown.exercises[0].options).toEqual([
      { id: 'right', text: 'Golpe' },
      { id: 'wrong', text: 'Seguro' },
    ])
    const exercise = lesson.exercises[0]
    expect(checkAnswer(exercise, 'wrong')).toEqual({
      correct: false,
      feedback: null,
      rightOptionIds: ['right'],
    })
    expect(checkAnswer(exercise, 'right')).toEqual({
      correct: true,
      feedback: 'Prazo curto.',
      rightOptionIds: ['right'],
    })
    expect(checkAnswer(exercise, 'nope')).toBeUndefined()
    expect(allAnswered(lesson, new Map([['a', 'right']]))).toBe(false)
    expect(
      allAnswered(
        lesson,
        new Map([
          ['a', 'right'],
          ['b', 'wrong'],
        ]),
      ),
    ).toBe(false)
    expect(
      allAnswered(
        lesson,
        new Map([
          ['a', 'right'],
          ['b', 'right'],
        ]),
      ),
    ).toBe(true)
  })

  it('counts the streak of days in a row, keeping it alive until the day ends', () => {
    const days = new Set(['2026-12-12', '2026-12-13', '2026-12-14'])
    expect(streakDays(days, '2026-12-14')).toBe(3)
    expect(streakDays(days, '2026-12-15')).toBe(3)
    expect(streakDays(days, '2026-12-16')).toBe(0)
    expect(streakDays(new Set(['2026-12-15', '2026-12-13']), '2026-12-15')).toBe(1)
    expect(localDate(new Date('2026-12-15T02:00:00Z'), 'America/Sao_Paulo')).toBe('2026-12-14')
  })

  it('sums the progress of the audience per track and per unit', () => {
    const overview = trackOverview(
      sampleTrack(),
      [ids.ana, ids.bruno],
      new Map([[ids.ana, new Set(['one', 'two', 'three'])]]),
    )
    expect(overview).toMatchObject({ people: 2, progress: 50, audience: 'everyone' })
    expect(overview.units.map((unit) => unit.progress)).toEqual([50, 50])
    expect(overview.units[0].lessons[1]).toEqual({ id: 'two', title: 'Dois', kind: 'choose', cases: 1 })
    expect(trackOverview(sampleTrack(), [], new Map()).progress).toBe(0)
  })

  it('accepts the starter tracks and rejects broken content', () => {
    for (const track of starterTracks) expect(trackSchema.safeParse(track).success).toBe(true)
    const noRightAnswer = sampleTrack()
    noRightAnswer.units[0].lessons[0].exercises[0].options[0].correct = false
    expect(trackSchema.safeParse(noRightAnswer).success).toBe(false)
    const repeated = sampleTrack()
    repeated.units[1].lessons[0].id = 'one'
    expect(trackSchema.safeParse(repeated).success).toBe(false)
  })
})
