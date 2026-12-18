const PREFIX = 'When a candidate asks "'
const MIDDLE = '", the people team answers: '

export type CandidateAnswer = {
  id: string
  question: string
  answer: string
  at: string
  by: string | null
  edited: boolean
}

export const answerLesson = (question: string, answer: string) => `${PREFIX}${question}${MIDDLE}${answer}`

export function parseAnswerLesson(lesson: string): { question: string; answer: string } | null {
  if (!lesson.startsWith(PREFIX)) return null
  const at = lesson.indexOf(MIDDLE, PREFIX.length)
  if (at < 0) return null
  return { question: lesson.slice(PREFIX.length, at), answer: lesson.slice(at + MIDDLE.length) }
}
