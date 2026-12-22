import { z } from 'zod'

export const raceColors = [
  'white',
  'black',
  'brown',
  'asian',
  'indigenous',
  'other',
  'prefer_not_to_say',
] as const
export const genderIdentities = [
  'cis_woman',
  'cis_man',
  'trans_woman',
  'trans_man',
  'travesti',
  'non_binary',
  'other',
  'prefer_not_to_say',
] as const
export const disabilityAnswers = ['no', 'yes', 'prefer_not_to_say'] as const

export const declarationSchema = z.object({
  raceColor: z.enum(raceColors).nullable(),
  genderIdentity: z.enum(genderIdentities).nullable(),
  disability: z.enum(disabilityAnswers).nullable(),
})
export type Declaration = z.infer<typeof declarationSchema>

export const emptyDeclaration: Declaration = { raceColor: null, genderIdentity: null, disability: null }

export const isEmptyDeclaration = (declaration: Declaration) =>
  Object.values(declaration).every((answer) => answer === null)

export function parseDeclaration(value: string | null): Declaration {
  return value ? declarationSchema.parse(JSON.parse(value)) : emptyDeclaration
}
