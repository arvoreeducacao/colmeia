import type { SealedTier } from './types.js'

export const personFieldTiers = {
  phone: 'personal',
  birth_date: 'personal',
  address: 'personal',
  emergency_contact: 'personal',
  salary: 'pay',
} as const satisfies Record<string, SealedTier>

export type PersonFieldName = keyof typeof personFieldTiers

export function personFieldTier(field: string): SealedTier | undefined {
  return Object.hasOwn(personFieldTiers, field) ? personFieldTiers[field as PersonFieldName] : undefined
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
