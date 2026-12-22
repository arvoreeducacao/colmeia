import type { SealedTier } from '../core/types.js'

export const profileFieldNames = ['phone', 'birth_date', 'address', 'emergency_contact'] as const
export type ProfileFieldName = (typeof profileFieldNames)[number]

export const profilePurpose = 'person_page'

export const pageTiers = ['personal', 'pay', 'self_declared'] as const satisfies readonly SealedTier[]
export type PageTier = (typeof pageTiers)[number]
