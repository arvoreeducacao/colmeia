import { z } from 'zod'
import type { TimelineEvent, Viewer } from '../core/types.js'
import { type ProfileFieldName, profileFieldNames, profilePurpose } from './fields.js'
import type { ProfileSource } from './source.js'

export const contactEventType = 'contact_updated'

const digitsOf = (value: string) => value.replace(/\D/g, '').length

export const contactRules: Record<ProfileFieldName, (value: string, today: string) => boolean> = {
  phone: (value: string) =>
    /^[\d\s()+.-]{8,40}$/.test(value) && digitsOf(value) >= 8 && digitsOf(value) <= 15,
  address: (value: string) => value.length >= 8 && value.length <= 300,
  emergency_contact: (value: string) => value.length >= 3 && value.length <= 200,
  birth_date: (value: string, today: string) =>
    z.iso.date().safeParse(value).success && value >= '1900-01-01' && value < today,
}

export const mayBeEmpty = (field: ProfileFieldName) => field === 'emergency_contact'

const trimmed = z
  .string()
  .max(400)
  .transform((value) => value.trim() || null)
  .nullable()
  .optional()

export const contactInputSchema = z
  .strictObject({ phone: trimmed, birth_date: trimmed, address: trimmed, emergency_contact: trimmed })
  .refine((input) => Object.values(input).some((value) => value !== undefined))
export type ContactInput = z.infer<typeof contactInputSchema>

const summaries: Record<ProfileFieldName, string> = {
  phone: 'Telefone atualizado',
  birth_date: 'Data de nascimento atualizada',
  address: 'Endereço atualizado',
  emergency_contact: 'Contato de emergência atualizado',
}

const refOf = (field: ProfileFieldName) => `person_field:${field}`

export const canEditContact = (viewer: Viewer, personId: string) => viewer.personId === personId

export function changedAt(events: readonly TimelineEvent[], field: ProfileFieldName): string | null {
  const dates = events
    .filter((event) => event.type === contactEventType && event.ref === refOf(field))
    .map((event) => event.occurredAt)
    .sort()
  return dates.at(-1) ?? null
}

export type ContactResult = { status: 'ok' | 'forbidden' } | { status: 'invalid'; field: ProfileFieldName }

export async function changeContact(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
  input: ContactInput,
  { today, now }: { today: string; now: Date },
): Promise<ContactResult> {
  if (!canEditContact(viewer, personId)) return { status: 'forbidden' }
  const changes = profileFieldNames.flatMap((field) => {
    const value = input[field]
    return value === undefined ? [] : [{ field, value }]
  })
  const wrong = changes.find(({ field, value }) =>
    value === null ? !mayBeEmpty(field) : !contactRules[field](value, today),
  )
  if (wrong) return { status: 'invalid', field: wrong.field }
  for (const { field, value } of changes) {
    const seen = { changed: false }
    await source.reviseField(viewer, personId, field, profilePurpose, (current) => {
      seen.changed = current !== value
      return value
    })
    if (!seen.changed) continue
    await source.appendEvent({
      personId,
      type: contactEventType,
      occurredAt: now.toISOString(),
      source: 'profile',
      tier: 'personal',
      summary: summaries[field],
      ref: refOf(field),
    })
  }
  return { status: 'ok' }
}
