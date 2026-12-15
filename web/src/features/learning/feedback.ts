import { interpolate, plural } from '../../i18n/format.js'
import type { Framing, LessonView, Question, TrackPath } from './api.js'
import { messages } from './messages.js'

export type Tone = 'danger' | 'safe'

export const wordsFor = (framing: Framing) => messages.lesson.words[framing]

export function toneOf(question: Question, clue: number): Tone {
  return question.clues?.find((item) => item.n === clue)?.tone ?? 'danger'
}

export function feedbackTitle(question: Question, correct: boolean, framing: Framing): string {
  if (correct && question.rightTitle) return question.rightTitle
  if (!correct && question.wrongTitle) return question.wrongTitle
  const words = wordsFor(framing)
  const { feedback } = messages.lesson
  switch (question.kind) {
    case 'judge':
      if (question.answer === 'safe') return correct ? feedback.rightSafe : feedback.wrongSafe
      return correct ? words.rightRisky : words.wrongRisky
    case 'challenge':
      return correct ? words.foundAll : feedback.challengeWrong
    case 'spot':
      return correct ? feedback.spotRight : feedback.spotWrong
    case 'chat':
      return correct ? feedback.chatRight : feedback.chatWrong
    case 'choice':
      return correct ? feedback.right : feedback.wrong
  }
}

export function rightAnswerText(question: Question): string | null {
  if ((question.kind === 'choice' || question.kind === 'chat') && question.answer !== undefined) {
    return question.options[question.answer] ?? null
  }
  return null
}

export function endText(track: TrackPath, lessonId: string): string | null {
  const unitIndex = track.units.findIndex((unit) => unit.lessons.some((lesson) => lesson.id === lessonId))
  const unit = track.units[unitIndex]
  const lesson = unit?.lessons.find((item) => item.id === lessonId)
  if (!unit || !lesson) return null
  const { done } = messages.lesson
  if (lesson.kind === 'trophy') {
    const next = track.units[unitIndex + 1]
    return next ? interpolate(done.unitDone, { unit: unit.title, next: next.title }) : null
  }
  if (lesson.kind === 'challenge') return interpolate(done.challengeDone, { unit: unit.title })
  if (!unit.lessons.some((item) => item.kind === 'challenge')) return null
  const left = unit.lessons.filter(
    (item) => item.kind !== 'challenge' && item.kind !== 'trophy' && item.state !== 'done',
  ).length
  return plural(left, done.toChallenge)
}

export function followUps(
  framing: Framing,
  contacts: LessonView['contacts'],
): { ask: string; reply: string }[] {
  const email = framing === 'privacy' ? contacts.privacy : contacts.report
  return messages.lesson.hint.followUps[framing].map((item) => ({
    ask: item.ask,
    reply: email ? interpolate(item.reply, { email }) : item.fallback,
  }))
}
