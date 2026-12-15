import type { Tier } from '../core/types.js'

export const profileFields = [
  { field: 'phone', tier: 'personal' },
  { field: 'birth_date', tier: 'personal' },
  { field: 'address', tier: 'personal' },
  { field: 'emergency_contact', tier: 'personal' },
  { field: 'salary', tier: 'pay' },
] as const satisfies readonly { field: string; tier: Tier }[]

export type ProfileFieldName = (typeof profileFields)[number]['field']

export const profileFieldNames = profileFields.map((entry) => entry.field) as [
  ProfileFieldName,
  ...ProfileFieldName[],
]

export const profilePurpose = 'person_page'

export function profileFieldTier(field: string): Tier | undefined {
  return profileFields.find((entry) => entry.field === field)?.tier
}
