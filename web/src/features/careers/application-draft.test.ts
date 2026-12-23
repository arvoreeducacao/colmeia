import { describe, expect, it } from 'vitest'
import { type ApplicationDraft, clearDraft, readDraft, saveDraft } from './application-draft.js'

const memory = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

const draft: ApplicationDraft = {
  case: 'Escreva a primeira mensagem.',
  step: 'case',
  startedAt: 1_000,
  answer: 'Olá, vi o seu pedido.',
  resumeFileLost: false,
  details: {
    name: 'Pessoa Exemplo',
    email: 'pessoa@example.com',
    phone: '',
    city: '',
    linkedin: '',
    resume: 'Dois anos em vendas',
    heardFrom: null,
    referredBy: '',
    answers: {},
  },
}

describe('application draft', () => {
  it('brings back the details, the answer and the start of the assessment', () => {
    const store = memory()
    saveDraft('sdr-junior', draft, store)
    expect(readDraft('sdr-junior', draft.case, store)).toEqual(draft)
    expect(readDraft('other-opening', draft.case, store)).toBeNull()
  })

  it('goes back to the details when the résumé file has to be sent again', () => {
    const store = memory()
    saveDraft('sdr-junior', { ...draft, resumeFileLost: true }, store)
    expect(readDraft('sdr-junior', draft.case, store)).toMatchObject({
      step: 'details',
      answer: draft.answer,
      startedAt: 1_000,
    })
  })

  it('drops the answer and the clock when the assessment changed', () => {
    const store = memory()
    saveDraft('sdr-junior', draft, store)
    expect(readDraft('sdr-junior', 'Outro caso.', store)).toMatchObject({
      step: 'details',
      answer: '',
      startedAt: null,
      details: draft.details,
    })
  })

  it('forgets everything once the application is sent, and ignores what it cannot read', () => {
    const store = memory()
    saveDraft('sdr-junior', draft, store)
    clearDraft('sdr-junior', store)
    expect(readDraft('sdr-junior', draft.case, store)).toBeNull()
    store.setItem('colmeia.application.sdr-junior', '{broken')
    expect(readDraft('sdr-junior', draft.case, store)).toBeNull()
    expect(readDraft('sdr-junior', draft.case, null)).toBeNull()
  })
})
