import { describe, expect, it } from 'vitest'
import { cutoffNotice, LATE_MS, lineAfter, lineWaiting, waitingNotice } from './cutoff.js'
import {
  type CutLine,
  cutLineSchema,
  cutTimes,
  lineIsDue,
  lineIsRefused,
  worksUntilLastDay,
} from './model.js'
import { fallbackScript, scriptPrompt, withoutNotice } from './prompts.js'

const now = new Date('2027-01-11T17:42:00Z')
const endOfLastDay = new Date('2027-01-21T21:00:00Z')
const line = (patch: Partial<CutLine> = {}): CutLine =>
  cutLineSchema.parse({ system: 'google', at: now.toISOString(), state: 'pending', ...patch })

describe('when the accounts of who leaves close', () => {
  it('closes the e-mail at the confirmation and Slack one hour later when the notice is paid', () => {
    expect(cutTimes({ notice: { kind: 'paid' } }, now, endOfLastDay)).toEqual({
      google: now,
      slack: new Date('2027-01-11T18:42:00Z'),
    })
  })

  it('waits for the end of the last day of who still works, and never for just cause', () => {
    for (const kind of ['worked', 'none'] as const) {
      expect(cutTimes({ notice: { kind } }, now, endOfLastDay)).toEqual({
        google: endOfLastDay,
        slack: new Date('2027-01-21T22:00:00Z'),
      })
    }
    expect(worksUntilLastDay({ notice: { kind: 'none' }, immediate: true })).toBe(false)
    expect(cutTimes({ notice: { kind: 'worked' } }, now, new Date('2027-01-10T21:00:00Z')).google).toEqual(
      now,
    )
  })

  it('knows when a line is due', () => {
    const before = new Date(now.getTime() - 1)
    expect(lineIsDue(line(), before)).toBe(false)
    expect(lineIsDue(line(), now)).toBe(true)
    expect(lineIsDue(line({ state: 'failed', nextAt: now.toISOString() }), before)).toBe(false)
    expect(lineIsDue(line({ state: 'failed', nextAt: now.toISOString() }), now)).toBe(true)
    expect(lineIsDue(line({ state: 'manual' }), now)).toBe(false)
    expect(lineIsDue(line({ state: 'done' }), now)).toBe(false)
  })
})

describe('what happens to an account after each try', () => {
  it('retries in five minutes for an hour and then every hour', () => {
    const failed = { outcome: 'failed', reason: 'Não deu para falar com o Google.' } as const
    expect(lineAfter(line(), failed, now)).toMatchObject({
      state: 'failed',
      attempts: 1,
      nextAt: '2027-01-11T17:47:00.000Z',
      reason: failed.reason,
    })
    expect(lineAfter(line({ state: 'failed', attempts: 11 }), failed, now).nextAt).toBe(
      '2027-01-11T18:42:00.000Z',
    )
  })

  it('counts an account that no longer exists as closed', () => {
    expect(lineAfter(line(), { outcome: 'absent' }, now)).toMatchObject({
      state: 'done',
      doneAt: now.toISOString(),
      reason: null,
    })
  })

  it('writes the notice to the people team without markup from the name', () => {
    const text = cutoffNotice(
      line({ system: 'slack', state: 'manual' }),
      '<!channel> Nina',
      'America/Sao_Paulo',
      'https://people.example.com/offboardings/1',
    )
    expect(text).toContain('*Encerre o Slack de &lt;!channel&gt; Nina*')
    expect(text).toContain('<https://people.example.com/offboardings/1|Abrir o desligamento>')
  })
})

describe('an e-mail that waits for the confirmation of the people team', () => {
  const later = (ms: number) => new Date(now.getTime() + ms)

  it('tells once that it waits, once that it is late, and keeps waiting', () => {
    const silent = lineWaiting(line(), false, now)
    expect(silent).toMatchObject({ news: null, line: { state: 'pending', wait: { toldAt: null } } })
    const first = lineWaiting(silent.line, true, now)
    expect(first).toMatchObject({ news: 'waiting', line: { state: 'pending', reason: null, nextAt: null } })
    expect(lineWaiting(first.line, true, later(LATE_MS - 1))).toEqual({ line: first.line, news: null })
    expect(lineWaiting(first.line, false, later(LATE_MS)).news).toBeNull()
    const late = lineWaiting(first.line, true, later(LATE_MS))
    expect(late).toMatchObject({ news: 'late', line: { state: 'pending' } })
    expect(lineWaiting(late.line, true, later(LATE_MS * 50))).toEqual({ line: late.line, news: null })
  })

  it('goes back to waiting after a failure, and a refusal starts the wait again', () => {
    const told = lineWaiting(line(), true, now).line
    const failed = lineAfter(told, { outcome: 'failed', reason: 'O serviço não respondeu.' }, now)
    expect(lineWaiting(failed, true, now)).toMatchObject({
      news: null,
      line: { state: 'pending', reason: null },
    })
    const refused = lineAfter(told, { outcome: 'refused', reason: 'Recusado.' }, now)
    expect(refused).toMatchObject({ state: 'failed', nextAt: null, wait: { toldAt: null, lateAt: null } })
    expect([refused, failed].map(lineIsRefused)).toEqual([true, false])
    expect(lineWaiting(refused, true, now).news).toBe('waiting')
  })

  it('never calls the wait a failure, and links the page to confirm', () => {
    const input = {
      line: line(),
      name: '<!channel> Nina',
      now,
      timeZone: 'America/Sao_Paulo',
      confirmLink: 'https://exits.example.com/exits/1',
      link: 'https://people.example.com/offboardings/1',
    }
    const waiting = waitingNotice({ ...input, late: false })
    expect(waiting).toBe(
      [
        '*A suspensão do e-mail de &lt;!channel&gt; Nina espera uma confirmação*',
        'Era para acontecer às 14:42. Assim que alguém do time de Gente confirmar a saída, a Colmeia suspende o e-mail sozinha.',
        '<https://exits.example.com/exits/1|Abrir a página para confirmar>',
      ].join('\n'),
    )
    const late = waitingNotice({ ...input, now: later(24 * 60 * 60 * 1000), late: true, confirmLink: null })
    expect(late).toContain('está atrasada*')
    expect(late).toContain('às 14:42 de 11/1 e ainda espera a confirmação de alguém do time de Gente.')
    expect(late).toContain('<https://people.example.com/offboardings/1|Abrir o desligamento>')
    for (const text of [waiting, late]) expect(text).not.toMatch(/falh|erro|ainda está aberto/i)
  })

  it('says that a refusal keeps the e-mail open, without a promise to try again', () => {
    const refused = lineAfter(
      line(),
      { outcome: 'refused', reason: 'O time de Gente recusou o pedido.' },
      now,
    )
    const text = cutoffNotice(refused, 'Nina', 'America/Sao_Paulo', null)
    expect(text).toContain('*O e-mail de Nina ainda está aberto*')
    expect(text).toContain('recusou o pedido. Peça o ok de novo no desligamento')
    expect(text).not.toContain('tenta de novo')
  })
})

describe('the script without the AI', () => {
  it('says when each account closes', () => {
    const paid = fallbackScript('Nina', '2027-01-21', { kind: 'paid', days: 30 }, false).join(' ')
    expect(paid).toContain('suspenso logo depois desta conversa')
    const worked = fallbackScript('Nina', '2027-01-21', { kind: 'worked', days: 30 }, true).join(' ')
    expect(worked).toContain('às 18h de 21/1')
    expect(worked).toContain('até as 19h')
  })

  it('speaks of the contract, not of the CLT, to a service provider', () => {
    for (const leaverDecided of [true, false]) {
      const none = { kind: 'none', days: 0 } as const
      const script = fallbackScript('Nina', '2027-01-21', none, true, leaverDecided, true).join(' ')
      expect(script).toContain('encerramento do contrato')
      expect(script).not.toMatch(/rescis|aviso prévio/)
    }
  })
  it('speaks of notice only when it is given, whatever the contract', () => {
    const none = { kind: 'none', days: 0 } as const
    const given = { kind: 'worked', days: 30 } as const
    const promptWith = (notice: typeof none | typeof given, contractor: boolean) =>
      scriptPrompt({
        firstName: 'Nina',
        lastDay: '2027-01-21',
        notice,
        staysUntilLastDay: true,
        contractor,
        leaverDecided: true,
        guide: 'Agradeça.',
        documents: [],
        feedback: null,
        lessons: [],
      })
    for (const contractor of [true, false]) {
      expect(promptWith(none, contractor)).not.toMatch(/aviso|notice/i)
      expect(promptWith(given, contractor)).toContain('aviso trabalhado de 30 dias')
      for (const leaverDecided of [true, false]) {
        const script = (notice: typeof none | typeof given) =>
          fallbackScript('Nina', '2027-01-21', notice, true, leaverDecided, contractor).join(' ')
        expect(script(none)).not.toMatch(/\baviso\b/i)
        expect(script(given)).toContain('aviso trabalhado de 30 dias')
      }
    }
  })

  it('takes out the sentences about the notice period and keeps the verb', () => {
    const kept = [
      'Avise sobre os acessos.',
      'Avise a pessoa que o e-mail fecha às 18:00.',
      'O time de Gente avisa a data da entrevista.',
    ]
    expect(
      withoutNotice([
        ...kept,
        'Confirme que o último dia de trabalho é 21/1. Não há prazo de aviso informado, então não fale de aviso prévio.',
        'Informe o último dia: 21/1. Não fale de aviso prévio, pois o prazo não foi informado.',
        'O aviso trabalhado segue até o fim.',
      ]),
    ).toEqual([...kept, 'Confirme que o último dia de trabalho é 21/1.', 'Informe o último dia: 21/1.'])
  })
})
