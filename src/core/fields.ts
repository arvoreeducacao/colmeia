import type { SealedTier } from './types.js'

export const personFieldTiers = {
  phone: 'personal',
  personal_email: 'personal',
  birth_date: 'personal',
  address: 'personal',
  emergency_contact: 'personal',
  cpf: 'personal',
  national_id: 'personal',
  pis: 'personal',
  bank_account: 'personal',
  exit_type: 'personal',
  exit_reason: 'personal',
  education: 'personal',
  salary: 'pay',
  salary_history: 'pay',
  self_declaration: 'self_declared',
} as const satisfies Record<string, SealedTier>

export type PersonFieldName = keyof typeof personFieldTiers

export const personFieldFamilies = {
  document: 'personal',
  health_document: 'health',
} as const satisfies Record<string, SealedTier>

export type PersonFieldFamily = keyof typeof personFieldFamilies

const familyKey = /^[a-z][a-z0-9_]{0,39}$/

export function familyField(family: PersonFieldFamily, key: string): string {
  if (!familyKey.test(key)) throw new UnknownField(`${family}:${key}`)
  return `${family}:${key}`
}

export function personFieldTier(field: string): SealedTier | undefined {
  if (Object.hasOwn(personFieldTiers, field)) return personFieldTiers[field as PersonFieldName]
  const separator = field.indexOf(':')
  if (separator < 0) return undefined
  const family = field.slice(0, separator)
  if (!Object.hasOwn(personFieldFamilies, family) || !familyKey.test(field.slice(separator + 1))) {
    return undefined
  }
  return personFieldFamilies[family as PersonFieldFamily]
}

export class FieldReadDenied extends Error {
  constructor(field: string) {
    super(`field read denied: ${field}`)
    this.name = 'FieldReadDenied'
  }
}

export class UnknownField extends Error {
  constructor(field: string) {
    super(`unknown person field: ${field}`)
    this.name = 'UnknownField'
  }
}
