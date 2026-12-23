import { z } from 'zod'
import { heardFromOptions } from './careers-client.js'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const draftSchema = z.object({
  case: z.string(),
  step: z.enum(['details', 'case']),
  startedAt: z.number().nullable(),
  answer: z.string(),
  resumeFileLost: z.boolean(),
  details: z.object({
    name: z.string(),
    email: z.string(),
    phone: z.string(),
    city: z.string(),
    linkedin: z.string(),
    resume: z.string(),
    heardFrom: z.enum(heardFromOptions).nullable(),
    referredBy: z.string(),
    answers: z.record(z.string(), z.string()),
  }),
})

export type ApplicationDraft = z.infer<typeof draftSchema>

const storageKey = (slug: string) => `colmeia.application.${slug}`

const session = (): Store | null => {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

export function readDraft(
  slug: string,
  currentCase: string,
  store: Store | null = session(),
): ApplicationDraft | null {
  try {
    const draft = draftSchema.parse(JSON.parse(store?.getItem(storageKey(slug)) ?? 'null'))
    const sameCase = draft.case === currentCase
    return {
      ...draft,
      case: currentCase,
      step: draft.resumeFileLost || !sameCase ? 'details' : draft.step,
      startedAt: sameCase ? draft.startedAt : null,
      answer: sameCase ? draft.answer : '',
    }
  } catch {
    return null
  }
}

export function saveDraft(slug: string, draft: ApplicationDraft, store: Store | null = session()): void {
  try {
    store?.setItem(storageKey(slug), JSON.stringify(draft))
  } catch {
    return
  }
}

export function clearDraft(slug: string, store: Store | null = session()): void {
  try {
    store?.removeItem(storageKey(slug))
  } catch {
    return
  }
}
