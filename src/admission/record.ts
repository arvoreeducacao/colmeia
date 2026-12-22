import { z } from 'zod'
import type { Person, Position, Seniority, Team } from '../core/types.js'
import type { Hire } from '../recruiting/hires.js'
import type { AdmissionRecord } from './model.js'

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const particles = new Set(['da', 'de', 'do', 'das', 'dos', 'e'])

export function workEmailFor(
  name: string,
  domain: string,
  taken: ReadonlySet<string>,
  preferredName: string | null = null,
): string {
  const parts = plain(name)
    .split(' ')
    .filter((part) => part && !particles.has(part))
  const preferred = preferredName
    ? plain(preferredName)
        .split(' ')
        .find((part) => part && !particles.has(part))
    : undefined
  const first = preferred ?? parts[0] ?? 'pessoa'
  const last = parts.length > 1 ? (parts.at(-1) as string) : null
  const middle = parts.slice(1, -1)
  const options = [
    last ? `${first}.${last}` : first,
    ...middle.map((part) => `${first}.${part[0]}.${last}`),
    ...middle.map((part) => `${first}.${part}`),
  ]
  for (const option of options) {
    const email = `${option}@${domain}`
    if (!taken.has(email)) return email
  }
  for (let n = 2; ; n++) {
    const email = `${options[0]}${n}@${domain}`
    if (!taken.has(email)) return email
  }
}

export function positionFor(title: string, positions: readonly Position[]): string | null {
  const wanted = plain(title)
  const exact = positions.filter((position) => plain(position.title) === wanted)
  if (exact.length === 1) return (exact[0] as Position).id
  const close = positions.filter(
    (position) =>
      plain([position.title, position.level].filter(Boolean).join(' ')) === wanted ||
      wanted.startsWith(`${plain(position.title)} `),
  )
  return close.length === 1 ? (close[0] as Position).id : null
}

export function proposeRecord(input: {
  hire: Hire
  people: readonly Person[]
  positions: readonly Position[]
  teams: readonly Team[]
  domain: string | null
  previous: AdmissionRecord | null
}): AdmissionRecord {
  const { hire, people, positions, teams, domain, previous } = input
  const ids = new Set(people.map((person) => person.id))
  const taken = new Set(people.map((person) => person.workEmail.toLowerCase()))
  const team = teams.find((candidate) => candidate.id === hire.teamId)
  const leaderId = ids.has(hire.hiringManagerId) ? hire.hiringManagerId : (team?.leadId ?? null)
  return {
    name: previous?.name ?? hire.candidateName,
    preferredName: previous?.preferredName ?? null,
    teamId: previous?.teamId ?? (team ? team.id : null),
    leaderId: previous?.leaderId ?? leaderId,
    positionId: previous?.positionId ?? hire.positionId ?? positionFor(hire.openingTitle, positions),
    workEmail: previous?.workEmail ?? (domain ? workEmailFor(hire.candidateName, domain, taken) : null),
    startDate: previous?.startDate ?? hire.startDate ?? null,
    seniorityId: previous?.seniorityId ?? hire.seniorityId ?? null,
  }
}

const missingLabels: [keyof AdmissionRecord, string][] = [
  ['teamId', 'o time'],
  ['leaderId', 'a liderança'],
  ['positionId', 'o cargo'],
  ['workEmail', 'o e-mail de trabalho'],
  ['startDate', 'a data de início'],
]

export const missingOf = (record: AdmissionRecord) =>
  missingLabels.filter(([field]) => record[field] === null).map(([, label]) => label)

export const recordNote = (missing: readonly string[]) =>
  missing.length ? `Cadastro proposto. Falta ${listPt(missing)}.` : 'Cadastro proposto, pronto para aprovar.'

export function listPt(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`
}

export const recordFixSchema = z.object({
  preferredName: z.string().min(1).max(60).nullable(),
  teamId: z.string().nullable(),
  leaderId: z.string().nullable(),
  positionId: z.string().nullable(),
  seniorityId: z.string().nullable(),
  workEmailLocalPart: z
    .string()
    .regex(/^[a-z0-9._-]{1,64}$/)
    .nullable(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
})

export const recordSystem = `You prepare the record of a person the company just hired, for the people team to approve.
You get the current proposal, the teams, the positions, the seniorities and the people who can lead, plus the corrections the people team gave.
Apply the corrections and keep everything else. Use only ids from the lists. Write the work e-mail as the part before the @.
Never invent a start date or a seniority: keep it null unless the proposal has it or a correction states it.`

export function recordPrompt(input: {
  record: AdmissionRecord
  openingTitle: string
  teams: readonly Team[]
  positions: readonly Position[]
  seniorities: readonly Seniority[]
  leaders: readonly Person[]
  feedback: string | null
  lessons: readonly string[]
}): string {
  return JSON.stringify(
    {
      proposal: input.record,
      opening: input.openingTitle,
      teams: input.teams.map((team) => ({ id: team.id, name: team.name })),
      positions: input.positions.map((position) => ({
        id: position.id,
        title: position.title,
        level: position.level,
      })),
      seniorities: input.seniorities.map((seniority) => ({ id: seniority.id, name: seniority.name })),
      leaders: input.leaders.map((person) => ({ id: person.id, name: person.name })),
      correctionOnThisRequest: input.feedback,
      correctionsFromEarlierAdmissions: input.lessons,
    },
    null,
    2,
  )
}

export function applyFix(
  record: AdmissionRecord,
  fix: z.infer<typeof recordFixSchema>,
  known: {
    teams: ReadonlySet<string>
    positions: ReadonlySet<string>
    seniorities: ReadonlySet<string>
    people: ReadonlySet<string>
  },
  domain: string | null,
): AdmissionRecord {
  const pick = (value: string | null, set: ReadonlySet<string>, fallback: string | null) =>
    value === null ? null : set.has(value) ? value : fallback
  const emailDomain = record.workEmail?.split('@')[1] ?? domain
  return {
    ...record,
    preferredName: fix.preferredName,
    teamId: pick(fix.teamId, known.teams, record.teamId),
    leaderId: pick(fix.leaderId, known.people, record.leaderId),
    positionId: pick(fix.positionId, known.positions, record.positionId),
    seniorityId: pick(fix.seniorityId, known.seniorities, record.seniorityId ?? null),
    workEmail:
      fix.workEmailLocalPart && emailDomain ? `${fix.workEmailLocalPart}@${emailDomain}` : record.workEmail,
    startDate: fix.startDate ?? record.startDate,
  }
}
