import { describe, expect, it } from 'vitest'
import type { DocumentsOutput } from './model.js'
import { documentsProgress, effectiveDocuments, requiredDone } from './service.js'

const collects = [
  { key: 'id_document', name: 'RG ou CNH', tier: 'personal' as const, required: true },
  { key: 'cpf', name: 'CPF', tier: 'personal' as const, required: false },
]
const received = { status: 'received' as const, issue: null, at: '2027-01-04T12:00:00.000Z' }
const requested = { status: 'requested' as const, issue: null, at: null }
const output = (cpf: DocumentsOutput['cpf'], cpfDocument = requested): DocumentsOutput => ({
  linkVersion: 1,
  sentAt: null,
  remindedAt: null,
  answered: null,
  documents: { id_document: received, cpf: cpfDocument },
  cpf,
})

describe('CPF number rule', () => {
  it('asks for the number even when every document arrived', () => {
    const state = output(undefined, received)
    expect(requiredDone(state, collects)).toBe(false)
    expect(documentsProgress(state, collects)).toBe('2 de 2 documentos. Falta o número do CPF.')
  })

  it('asks for the CPF document when the RG or CNH does not show the number', () => {
    const state = output({ number: 'typed', shownOnId: false })
    expect(effectiveDocuments(state, collects).find((d) => d.key === 'cpf')?.required).toBe(true)
    expect(requiredDone(state, collects)).toBe(false)
    expect(documentsProgress(state, collects)).toBe('1 de 2 documentos. Falta o CPF.')
  })

  it('waives the CPF document when the RG or CNH shows the number', () => {
    const state = output({ number: 'read', shownOnId: true })
    expect(effectiveDocuments(state, collects).find((d) => d.key === 'cpf')?.required).toBe(false)
    expect(requiredDone(state, collects)).toBe(true)
  })

  it('leaves templates without a CPF document alone', () => {
    const only = collects.slice(0, 1)
    expect(requiredDone(output(undefined), only)).toBe(true)
  })
})
