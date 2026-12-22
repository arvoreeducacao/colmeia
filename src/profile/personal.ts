import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import { canEditContact, changedAt } from './contact.js'
import { canEditEducation, educationEntrySchema, parseEducation, sortEducation } from './education.js'
import { profileFieldNames, profilePurpose } from './fields.js'
import type { ProfileSource } from './source.js'

export const personalSchema = z.object({
  fields: z.array(
    z.object({
      field: z.enum(profileFieldNames),
      value: z.string().nullable(),
      changedAt: z.iso.datetime().nullable(),
    }),
  ),
  education: z.array(educationEntrySchema),
  canEditEducation: z.boolean(),
  canEditContact: z.boolean(),
})
export type Personal = z.infer<typeof personalSchema>

export async function loadPersonal(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
): Promise<Personal> {
  const read = (field: string) => source.readField(viewer, personId, field, profilePurpose)
  const [events, education, ...values] = await Promise.all([
    source.listEvents(viewer, personId),
    read('education'),
    ...profileFieldNames.map((field) => read(field)),
  ])
  return {
    fields: profileFieldNames.map((field, index) => ({
      field,
      value: values[index] ?? null,
      changedAt: changedAt(events, field),
    })),
    education: sortEducation(parseEducation(education ?? null)),
    canEditEducation: canEditEducation(viewer, personId),
    canEditContact: canEditContact(viewer, personId),
  }
}
