import { describe, expect, it } from 'vitest'
import { familyField, personFieldTier, UnknownField } from './fields.js'

describe('person field tiers', () => {
  it('knows the admission fields', () => {
    expect(personFieldTier('personal_email')).toBe('personal')
    expect(personFieldTier('cpf')).toBe('personal')
    expect(personFieldTier('pis')).toBe('personal')
    expect(personFieldTier('bank_account')).toBe('personal')
  })

  it('seals the type and reason of an exit for the people team and payroll', () => {
    expect(personFieldTier('exit_type')).toBe('personal')
    expect(personFieldTier('exit_reason')).toBe('personal')
  })

  it('gives each document family its tier', () => {
    expect(personFieldTier('document:address_proof')).toBe('personal')
    expect(personFieldTier('health_document:medical_exam')).toBe('health')
  })

  it('refuses unknown families and malformed keys', () => {
    expect(personFieldTier('salary_document:x')).toBeUndefined()
    expect(personFieldTier('document:')).toBeUndefined()
    expect(personFieldTier('document:Address')).toBeUndefined()
    expect(personFieldTier('document:a:b')).toBeUndefined()
    expect(personFieldTier('toString')).toBeUndefined()
    expect(personFieldTier('document:constructor')).toBe('personal')
  })

  it('builds family fields only with a valid key', () => {
    expect(familyField('health_document', 'medical_exam')).toBe('health_document:medical_exam')
    expect(() => familyField('document', '../x')).toThrow(UnknownField)
  })
})
