import {
  isHttpUrl,
  type PrepKit,
  type PrepLink,
  type PrepSection,
  prepKitSchema,
  prepLimits,
} from './api/schemas.js'

export const prepPath = '/assessments/coding/prep'

export const defaultPractice = { minutes: 20, budgetUsd: 1 } as const

export const defaultOpensDays = 7

export type LinkRow = PrepLink & { key: string }
export type SectionRow = Omit<PrepSection, 'links'> & { key: string; links: LinkRow[] }
export type PrepForm = {
  howWeWork: string
  sections: SectionRow[]
  enabled: boolean
  mode: PrepKit['practice']['mode']
  challengeId: string | null
  minutes: string
  budgetUsd: string
  bring: PrepKit['bring']
  monthlyAiUsd: string
  personAiUsd: string
  opensEarly: boolean
  opensDays: string
}

export type PrepErrorCode =
  | 'required'
  | 'tooLong'
  | 'url'
  | 'minutes'
  | 'budget'
  | 'monthlyAi'
  | 'personAi'
  | 'opensDays'
  | 'challenge'
  | 'tooManySections'
  | 'tooManyLinks'
export type PrepErrors = Record<string, PrepErrorCode | undefined>

let counter = 0
export const rowKey = () => {
  counter += 1
  return `row-${counter}`
}

export const emptyLink = (): LinkRow => ({ key: rowKey(), title: '', url: '', why: '' })
export const emptySection = (): SectionRow => ({ key: rowKey(), title: '', body: '', links: [] })

export function formOf(kit: PrepKit): PrepForm {
  return {
    howWeWork: kit.howWeWork,
    sections: kit.sections.map((section) => ({
      ...section,
      key: rowKey(),
      links: section.links.map((link) => ({ ...link, key: rowKey() })),
    })),
    enabled: kit.practice.enabled,
    mode: kit.practice.mode,
    challengeId: kit.practice.challengeId,
    minutes: String(kit.practice.minutes),
    budgetUsd: String(kit.practice.budgetUsd).replace('.', ','),
    bring: kit.bring,
    monthlyAiUsd: String(kit.monthlyAiUsd).replace('.', ','),
    personAiUsd: String(kit.personAiUsd).replace('.', ','),
    opensEarly: kit.opensDaysBefore === null,
    opensDays: String(kit.opensDaysBefore ?? defaultOpensDays),
  }
}

export const sectionKey = (index: number, field: 'title' | 'body') => `sections.${index}.${field}`
export const linkKey = (section: number, link: number, field: 'title' | 'url' | 'why') =>
  `sections.${section}.links.${link}.${field}`

const parseNumber = (value: string) => {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return Number.NaN
  return Number(normalized)
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return [...items]
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item as T)
  return next
}

export function validatePrep(
  form: PrepForm,
  activeIds: ReadonlySet<string>,
): { errors: PrepErrors; kit?: undefined } | { errors?: undefined; kit: PrepKit } {
  const errors: PrepErrors = {}
  const text = (key: string, value: string, max: number, required: boolean) => {
    const trimmed = value.trim()
    if (required && !trimmed) errors[key] = 'required'
    else if (trimmed.length > max) errors[key] = 'tooLong'
    return trimmed
  }
  const howWeWork = text('howWeWork', form.howWeWork, prepLimits.howWeWork, false)
  if (form.sections.length > prepLimits.sections) errors.sections = 'tooManySections'
  const sections = form.sections.map((section, index) => {
    if (section.links.length > prepLimits.links) errors[`sections.${index}.links`] = 'tooManyLinks'
    return {
      title: text(sectionKey(index, 'title'), section.title, prepLimits.sectionTitle, true),
      body: text(sectionKey(index, 'body'), section.body, prepLimits.sectionBody, false),
      links: section.links.map((link, at) => {
        const url = text(linkKey(index, at, 'url'), link.url, prepLimits.url, true)
        if (url && !errors[linkKey(index, at, 'url')] && !isHttpUrl(url))
          errors[linkKey(index, at, 'url')] = 'url'
        return {
          title: text(linkKey(index, at, 'title'), link.title, prepLimits.linkTitle, true),
          url,
          why: text(linkKey(index, at, 'why'), link.why, prepLimits.why, false),
        }
      }),
    }
  })
  const minutes = parseNumber(form.minutes)
  const minutesOk =
    Number.isInteger(minutes) && minutes >= prepLimits.minutes.min && minutes <= prepLimits.minutes.max
  if (!minutesOk && form.enabled) errors.minutes = 'minutes'
  const budgetUsd = parseNumber(form.budgetUsd)
  const budgetOk =
    Number.isFinite(budgetUsd) && budgetUsd >= prepLimits.budget.min && budgetUsd <= prepLimits.budget.max
  if (!budgetOk && form.enabled) errors.budgetUsd = 'budget'
  const monthlyAiUsd = parseNumber(form.monthlyAiUsd)
  if (
    !Number.isFinite(monthlyAiUsd) ||
    monthlyAiUsd < prepLimits.monthlyAi.min ||
    monthlyAiUsd > prepLimits.monthlyAi.max
  )
    errors.monthlyAiUsd = 'monthlyAi'
  const personAiUsd = parseNumber(form.personAiUsd)
  if (
    !Number.isFinite(personAiUsd) ||
    personAiUsd < prepLimits.personAi.min ||
    personAiUsd > prepLimits.personAi.max
  )
    errors.personAiUsd = 'personAi'
  const opensDays = parseNumber(form.opensDays)
  if (
    !form.opensEarly &&
    !(
      Number.isInteger(opensDays) &&
      opensDays >= prepLimits.opensDays.min &&
      opensDays <= prepLimits.opensDays.max
    )
  )
    errors.opensDays = 'opensDays'
  if (form.enabled && form.mode === 'challenge' && (!form.challengeId || !activeIds.has(form.challengeId)))
    errors.challengeId = 'challenge'
  if (Object.values(errors).some(Boolean)) return { errors }
  return {
    kit: {
      howWeWork,
      sections,
      practice: {
        enabled: form.enabled,
        mode: form.mode,
        challengeId: form.challengeId && activeIds.has(form.challengeId) ? form.challengeId : null,
        minutes: minutesOk ? minutes : defaultPractice.minutes,
        budgetUsd: budgetOk ? budgetUsd : defaultPractice.budgetUsd,
      },
      bring: form.bring,
      monthlyAiUsd,
      personAiUsd,
      opensDaysBefore: form.opensEarly ? null : opensDays,
    },
  }
}

export const exportedKit = (kit: PrepKit) => `${JSON.stringify({ version: 1, ...kit }, null, 2)}\n`

export function importedKit(source: string): PrepKit | null {
  try {
    const parsed = prepKitSchema.safeParse(JSON.parse(source))
    if (!parsed.success) return null
    const { howWeWork, sections } = parsed.data
    return howWeWork.trim() || sections.length > 0 ? parsed.data : null
  } catch {
    return null
  }
}

export function firstErrorKey(errors: PrepErrors): string | undefined {
  return Object.keys(errors).find((key) => errors[key])
}
