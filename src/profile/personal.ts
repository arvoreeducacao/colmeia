import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import { canEditEducation, educationEntrySchema, parseEducation, sortEducation } from './education.js'
import { profileFieldNames, profilePurpose } from './fields.js'
import type { ProfileSource } from './source.js'

export const personalSchema = z.object({
  fields: z.array(z.object({ field: z.enum(profileFieldNames), value: z.string().nullable() })),
  education: z.array(educationEntrySchema),
  canEditEducation: z.boolean(),
})
export type Personal = z.infer<typeof personalSchema>

export async function loadPersonal(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
): Promise<Personal> {
  const read = (field: string) => source.readField(viewer, personId, field, profilePurpose)
  const [education, ...values] = await Promise.all([
    read('education'),
    ...profileFieldNames.map((field) => read(field)),
  ])
  return {
    fields: profileFieldNames.map((field, index) => ({ field, value: values[index] ?? null })),
    education: sortEducation(parseEducation(education ?? null)),
    canEditEducation: canEditEducation(viewer, personId),
  }
}
