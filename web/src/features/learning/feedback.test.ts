import { describe, expect, it } from 'vitest'
import type { Question } from './api.js'
import { doneExample, exampleQuestion, lessonExample } from './example-data.js'
import { endText, feedbackTitle, followUps, rightAnswerText, toneOf } from './feedback.js'

const question = (id: string): Question => {
  const found = exampleQuestion(id)
  if (!found) throw new Error(id)
  return found
}

describe('lesson feedback', () => {
  it('titles the verdict by kind, answer and framing', () => {
    expect(feedbackTitle(question('fake-invoice'), true, 'scam')).toBe('Isso! Era golpe.')
    expect(feedbackTitle(question('fake-invoice'), false, 'scam')).toBe('Era golpe. Olha as pistas:')
    expect(feedbackTitle(question('fake-invoice'), false, 'privacy')).toBe('Era arriscado. Olha as pistas:')
    const safe = { ...question('fake-invoice'), answer: 'safe' } as Question
    expect(feedbackTitle(safe, true, 'scam')).toBe('Isso! Era seguro.')
    expect(feedbackTitle(safe, false, 'scam')).toBe('Esse era seguro. Olha por quê:')
    expect(feedbackTitle({ ...safe, wrongTitle: 'Esse era seguro.' }, false, 'scam')).toBe('Esse era seguro.')
    expect(feedbackTitle(question('fake-login'), true, 'scam')).toBe('Isso! Achou a pista.')
    expect(feedbackTitle(question('team-agenda'), false, 'scam')).toBe('Quase. A melhor resposta é:')
    expect(feedbackTitle(question('inbox-morning'), true, 'privacy')).toBe('Isso! Achou todos os riscos.')
    expect(feedbackTitle(question('inbox-morning'), false, 'scam')).toBe('Quase. Olha cada um:')
  })

  it('shows the right option and the tone of each clue', () => {
    expect(rightAnswerText(question('team-agenda'))).toBe('O endereço depois do @')
    expect(rightAnswerText(question('fake-invoice'))).toBeNull()
    expect(toneOf(question('inbox-morning'), 2)).toBe('safe')
    expect(toneOf(question('inbox-morning'), 1)).toBe('danger')
    expect(toneOf(question('inbox-morning'), 9)).toBe('danger')
  })

  it('tells what comes next in the unit', () => {
    expect(endText(doneExample.track, 'email-link')).toBe('Falta 1 lição para o desafio do dia.')
    expect(endText(doneExample.track, 'email-challenge')).toBe(
      'Desafio vencido! Falta só o troféu da unidade E-mail que morde.',
    )
    expect(endText(doneExample.track, 'email-trophy')).toBe(
      'Você fechou a unidade E-mail que morde. A próxima é WhatsApp e ligação.',
    )
    expect(endText(doneExample.track, 'incident-trophy')).toBeNull()
    expect(endText(doneExample.track, 'missing')).toBeNull()
    const noChallenge = {
      ...doneExample.track,
      units: [{ ...doneExample.track.units[0], lessons: doneExample.track.units[0].lessons.slice(0, 2) }],
    }
    expect(endText(noChallenge, 'email-sender')).toBeNull()
  })

  it('answers the follow-up questions with the contact of the framing', () => {
    const scam = followUps('scam', lessonExample.contacts)
    expect(scam.map((item) => item.ask)).toEqual([
      'E se eu já tivesse clicado?',
      'Como eu aviso a segurança?',
    ])
    expect(scam[1].reply).toBe('Encaminhe a mensagem para seguranca@example.com, o e-mail da segurança.')
    expect(followUps('privacy', lessonExample.contacts)[1].reply).toContain('privacidade@example.com')
    expect(followUps('scam', { report: null, privacy: null })[1].reply).toBe(
      'Avise a segurança da empresa pelo canal de sempre.',
    )
  })
})
