import { describe, expect, it } from 'vitest'
import { type Lesson, questionSchema, type Track, trackSchema } from './content.js'
import { orgFrom } from './curriculum/index.js'
import {
  allAnswered,
  byTrainingProgress,
  canOpen,
  checkAnswer,
  inAudience,
  isCorrect,
  leaderIds,
  lessonsOf,
  localDate,
  publicLesson,
  publicQuestion,
  streakDays,
  trackOverview,
  trackPath,
  trainingRecord,
} from './model.js'
import { starterTracks } from './starter-tracks.js'
import { answer, ids, notRisky, person, risky, sampleTrack } from './testing.js'

describe('learning model', () => {
  it('reaches people by status, position, team and leadership', () => {
    const ana = person(ids.ana, 'Ana Lima', { positionId: ids.sdr, teamId: ids.sales })
    const bruno = person(ids.bruno, 'Bruno Tavares', { leaderId: ids.ana })
    const gone = person(ids.caio, 'Caio Reis', { status: 'offboarded', leaderId: ids.bruno })
    const leaders = { leaders: leaderIds([ana, bruno, gone]), trained: new Set([ids.bruno]) }
    expect([...leaders.leaders]).toEqual([ids.ana])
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
    expect(inAudience(bruno, { kind: 'people', personIds: [ids.bruno] }, leaders)).toBe(true)
    expect(inAudience(ana, { kind: 'people', personIds: [ids.bruno] }, leaders)).toBe(false)
    expect(inAudience(bruno, { kind: 'security_trained' }, leaders)).toBe(true)
    expect(inAudience(ana, { kind: 'security_trained' }, leaders)).toBe(false)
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

  it('hides the answers and the clue marks until the person answers', () => {
    const lesson = lessonsOf(sampleTrack())[0]
    const shown = JSON.stringify(publicLesson(lesson))
    expect(shown).toContain('financeiro@empresa-pagamentos.com')
    expect(shown).toContain('Olhe o endereço.')
    for (const hidden of ['"answer"', '"clues"', '"clue"', 'Prazo curto']) expect(shown).not.toContain(hidden)
    const checked = checkAnswer(lesson.questions[0], notRisky)
    expect(checked.correct).toBe(false)
    expect(checked.question).toMatchObject({ answer: 'risky', clues: [{ n: 1, text: 'Prazo curto.' }] })
  })

  it('checks each kind of question', () => {
    const base = { prompt: 'Pergunta', clues: [], hint: { ask: 'Dica?', reply: ['Olhe.'] } }
    const chatCard = {
      channel: 'whatsapp' as const,
      contactName: 'Chefe',
      messages: [
        {
          from: 'them' as const,
          text: [{ text: 'Número novo', zone: 'number' }, ' e ', { text: 'pressa', zone: 'rush' }],
        },
      ],
    }
    const choice = { ...base, id: 'c', kind: 'choice' as const, options: ['a', 'b'], answer: 1 }
    const chat = { ...base, id: 'h', kind: 'chat' as const, card: chatCard, options: ['a', 'b'], answer: 0 }
    const spot = { ...base, id: 's', kind: 'spot' as const, card: chatCard, answer: ['number', 'rush'] }
    const item = (id: string, scam: boolean) => ({
      id,
      channel: 'sms' as const,
      from: 'X',
      preview: 'Oi',
      scam,
      clue: 1,
    })
    const challenge = {
      ...base,
      id: 'x',
      kind: 'challenge' as const,
      items: [item('one', true), item('two', false), item('three', true)],
    }
    expect(isCorrect(choice, answer({ option: 1 }))).toBe(true)
    expect(isCorrect(choice, answer({ option: 0 }))).toBe(false)
    expect(isCorrect(chat, answer({ option: 0 }))).toBe(true)
    expect(isCorrect(spot, answer({ zones: ['rush', 'number'] }))).toBe(true)
    expect(isCorrect(spot, answer({ zones: ['rush'] }))).toBe(false)
    expect(isCorrect(spot, answer({ zones: ['rush', 'number', 'number'] }))).toBe(true)
    expect(publicQuestion(questionSchema.parse(spot))).toMatchObject({ kind: 'spot', picks: 2 })
    expect(publicQuestion(questionSchema.parse(spot))).not.toHaveProperty('answer')
    expect(publicQuestion(questionSchema.parse(choice))).not.toHaveProperty('picks')
    expect(isCorrect(challenge, answer({ items: ['three', 'one'] }))).toBe(true)
    expect(isCorrect(challenge, answer({ items: ['one', 'two', 'three'] }))).toBe(false)
    expect(isCorrect(challenge, answer())).toBe(false)
    const lesson = lessonsOf(sampleTrack())[0]
    expect(allAnswered(lesson, new Map([['a', risky]]))).toBe(false)
    expect(
      allAnswered(
        lesson,
        new Map([
          ['a', risky],
          ['b', notRisky],
        ]),
      ),
    ).toBe(false)
    expect(
      allAnswered(
        lesson,
        new Map([
          ['a', risky],
          ['b', risky],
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
    expect(overview.units[0].lessons[1]).toEqual({ id: 'two', title: 'Dois', kind: 'choice', cases: 1 })
    expect(trackOverview(sampleTrack(), [], new Map()).progress).toBe(0)
  })

  it('accepts the starter tracks and rejects broken content', () => {
    for (const track of starterTracks(orgFrom({ name: 'Acme', domain: 'acme.com.br' }))) {
      expect(trackSchema.safeParse(track).success).toBe(true)
    }
    const broken = (change: (track: Track) => void) => {
      const track = sampleTrack()
      change(track)
      return trackSchema.safeParse(track).success
    }
    expect(broken(() => {})).toBe(true)
    expect(
      broken((track) => {
        track.units[1].steps[0].id = 'one'
      }),
    ).toBe(false)
    expect(
      broken((track) => {
        ;(track.units[0].steps[0] as Lesson).questions[1].id = 'a'
      }),
    ).toBe(false)
    const choiceOutOfRange = {
      id: 'c',
      kind: 'choice',
      prompt: 'Qual?',
      options: ['a', 'b'],
      answer: 2,
      clues: [],
      hint: { ask: 'Dica?', reply: ['Olhe.'] },
    }
    expect(questionSchema.safeParse(choiceOutOfRange).success).toBe(false)
    expect(questionSchema.safeParse({ ...choiceOutOfRange, answer: 1 }).success).toBe(true)
    const spotWithoutZone = {
      ...choiceOutOfRange,
      kind: 'spot',
      card: {
        channel: 'sms',
        contactName: 'X',
        messages: [{ from: 'them', text: { text: 'Oi', zone: 'hello' } }],
      },
      answer: ['bye'],
    }
    expect(questionSchema.safeParse(spotWithoutZone).success).toBe(false)
    expect(questionSchema.safeParse({ ...spotWithoutZone, answer: ['hello'] }).success).toBe(true)
    const calmChallenge = {
      ...choiceOutOfRange,
      kind: 'challenge',
      items: [
        { id: 'a', channel: 'sms', from: 'X', preview: 'Oi', scam: false, clue: 1 },
        { id: 'b', channel: 'sms', from: 'Y', preview: 'Oi', scam: false, clue: 2 },
      ],
    }
    expect(questionSchema.safeParse(calmChallenge).success).toBe(false)
  })

  it('records when a person first finished every lesson, in the company time zone', () => {
    const track = sampleTrack()
    const ana = person(ids.ana, 'Ana Lima')
    const done = (lessonId: string, completedAt: string, personId = ids.ana) => ({
      personId,
      trackId: 'basics',
      lessonId,
      completedAt,
    })
    const fresh = trainingRecord(track, ana, [], 'America/Sao_Paulo')
    expect(fresh).toMatchObject({
      done: 0,
      total: 3,
      stage: 'not_started',
      completedOn: null,
      privacyDoneOn: null,
    })
    const halfway = trainingRecord(
      track,
      ana,
      [done('three', '2026-12-15T02:00:00.000Z'), done('one', '2026-12-16T12:00:00.000Z', ids.bruno)],
      'America/Sao_Paulo',
    )
    expect(halfway).toMatchObject({
      done: 1,
      stage: 'in_progress',
      privacyDoneOn: '2026-12-14',
      completedOn: null,
    })
    const finished = trainingRecord(
      track,
      ana,
      [
        done('one', '2026-12-15T12:00:00.000Z'),
        done('two', '2026-12-16T12:00:00.000Z'),
        done('three', '2026-12-17T12:00:00.000Z'),
        done('two', '2026-12-20T12:00:00.000Z'),
        { ...done('one', '2026-12-01T12:00:00.000Z'), trackId: 'other' },
      ],
      'America/Sao_Paulo',
    )
    expect(finished).toEqual({
      personId: ids.ana,
      name: 'Ana Lima',
      email: 'ana.lima@example.com',
      done: 3,
      total: 3,
      stage: 'done',
      privacyDoneOn: '2026-12-17',
      completedOn: '2026-12-17',
    })
    const noPrivacy = sampleTrack({ units: [sampleTrack().units[0]] })
    expect(trainingRecord(noPrivacy, ana, [], 'America/Sao_Paulo').privacyDoneOn).toBeNull()
    const sorted = [
      { ...fresh, name: 'Zé' },
      { ...halfway, name: 'Bia' },
      { ...finished, name: 'Caio', completedOn: '2026-12-10' },
      { ...finished, name: 'Ana' },
      { ...fresh, name: 'Ana' },
    ].sort(byTrainingProgress)
    expect(sorted.map((item) => `${item.stage}:${item.name}`)).toEqual([
      'done:Ana',
      'done:Caio',
      'in_progress:Bia',
      'not_started:Ana',
      'not_started:Zé',
    ])
  })
})
