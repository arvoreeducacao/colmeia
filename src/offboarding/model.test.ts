import { describe, expect, it } from 'vitest'
import { canFollowRequest } from '../flows/permissions.js'
import {
  defaultNotice,
  fullYears,
  noticeDays,
  noticeText,
  payBy,
  proposedLastDay,
  severanceItems,
  splitNotice,
} from './model.js'

describe('offboarding rules', () => {
  it('counts the notice from full years of service, up to ninety days', () => {
    expect(fullYears('2023-03-01', '2027-02-28')).toBe(3)
    expect(fullYears('2023-03-01', '2027-03-01')).toBe(4)
    expect(fullYears(null, '2027-03-01')).toBe(0)
    expect(noticeDays('Demissão pela empresa', '2023-03-01', '2027-02-28')).toBe(39)
    expect(noticeDays('Demissão pela empresa', '1990-01-01', '2027-02-28')).toBe(90)
    expect(noticeDays('Acordo entre as partes', '2026-01-01', '2027-02-28')).toBe(33)
    expect(noticeDays('Pedido de demissão', '2010-01-01', '2027-02-28')).toBe(30)
    expect(noticeDays('Fim de contrato', '2010-01-01', '2027-02-28')).toBe(0)
  })

  it('works the notice of a resignation and pays the one of a dismissal unless told', () => {
    expect(defaultNotice('Pedido de demissão', null, 30)).toEqual({ kind: 'worked', days: 30, paidDays: 0 })
    expect(defaultNotice('Demissão pela empresa', null, 39)).toEqual({ kind: 'paid', days: 39, paidDays: 0 })
    expect(defaultNotice('Demissão pela empresa', 'worked', 39)).toEqual({
      kind: 'worked',
      days: 30,
      paidDays: 9,
    })
    expect(defaultNotice('Demissão pela empresa', 'worked', 39, 45)).toEqual({
      kind: 'worked',
      days: 39,
      paidDays: 0,
    })
    expect(defaultNotice('Fim de contrato', 'worked', 0)).toEqual({ kind: 'none', days: 0, paidDays: 0 })
    expect(proposedLastDay({ kind: 'worked', days: 30 }, '2027-01-11')).toBe('2027-02-10')
    expect(proposedLastDay({ kind: 'paid', days: 39 }, '2027-01-11')).toBe('2027-01-18')
    expect(payBy('2027-01-29')).toBe('2027-02-08')
  })

  it('works at most the configured days of the notice and pays the rest', () => {
    const split = splitNotice({ kind: 'worked', days: 42 })
    expect(split).toEqual({ kind: 'worked', days: 30, paidDays: 12 })
    expect(splitNotice({ kind: 'worked', days: 30, paidDays: 12 }, 30)).toEqual(split)
    expect(splitNotice({ kind: 'paid', days: 42 })).toEqual({ kind: 'paid', days: 42, paidDays: 0 })
    expect(proposedLastDay(split, '2027-01-11')).toBe('2027-02-10')
    expect(noticeText(split)).toBe('aviso trabalhado de 30 dias e indenizado de 12 dias')
    expect(severanceItems('Demissão pela empresa', split)).toContain('Aviso prévio indenizado de 12 dias')
    expect(severanceItems('Demissão pela empresa', { kind: 'worked', days: 30 })).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^Aviso prévio indenizado/)]),
    )
  })

  it('lists what payroll checks for each kind of exit', () => {
    expect(severanceItems('Demissão pela empresa', { kind: 'paid', days: 39 })).toContain(
      'Aviso prévio indenizado de 39 dias',
    )
    expect(severanceItems('Acordo entre as partes', { kind: 'paid', days: 30 })).toEqual(
      expect.arrayContaining(['Multa de 20% do FGTS', 'Metade do aviso prévio indenizado de 30 dias']),
    )
    expect(severanceItems('Pedido de demissão', { kind: 'worked', days: 30 })).toContain(
      'Sem multa nem saque do FGTS',
    )
    expect(severanceItems('Fim de contrato', { kind: 'none', days: 0 })).toContain('Guia de saque do FGTS')
  })

  it('keeps a confidential request away from its person unless they asked for it', () => {
    const subject = { personId: 'p', requestedBy: 'leader', leaderChain: ['leader'], confidential: true }
    const person = { personId: 'p', roles: ['employee' as const] }
    expect(canFollowRequest(person, subject, [])).toBe(false)
    expect(canFollowRequest(person, { ...subject, requestedBy: 'p' }, [])).toBe(true)
    expect(canFollowRequest(person, { ...subject, confidential: false }, [])).toBe(true)
    expect(canFollowRequest({ personId: 'leader', roles: ['employee'] }, subject, [])).toBe(true)
  })
})
