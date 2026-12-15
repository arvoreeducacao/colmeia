import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import type { RecruitingContext } from './context.js'
import type { GuidanceEntry } from './store.js'
import type { ScreeningResult } from './types.js'

export const guidanceInputSchema = z.object({ body: z.string().trim().max(4000) })

const COMPANY = 'company'
const openingScope = (openingId: string) => `opening:${openingId}`

const PROTECTED_STEMS = [
  'genero',
  'sexo',
  'sexual',
  'mulher',
  'homem',
  'homens',
  'feminin',
  'masculin',
  'raca',
  'racia',
  'etnia',
  'etnic',
  'negro',
  'negra',
  'pardo',
  'parda',
  'indigena',
  'cor da pele',
  'religi',
  'igreja',
  'idade',
  'idos',
  'jovem',
  'jovens',
  'gravid',
  'gestant',
  'gestacao',
  'maternidade',
  'paternidade',
  'filho',
  'filha',
  'casad',
  'solteir',
  'divorciad',
  'estado civil',
  'deficien',
  'pcd',
  'sotaque',
  'aparencia',
  'nacionalidade',
  'lgbt',
  'transgener',
  'transexual',
  'gender',
  'race',
  'racial',
  'ethnic',
  'religio',
  'pregnan',
  'disabilit',
  'disabled',
  'married',
  'nationality',
  'accent',
]

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const protectedPattern = new RegExp(`(?:^|[^a-z])(${PROTECTED_STEMS.join('|')})`, 'g')

export function protectedTermsIn(texts: string[]): string[] {
  const found = new Set<string>()
  for (const text of texts) {
    for (const match of fold(text).matchAll(protectedPattern)) found.add(match[1] as string)
  }
  return [...found]
}

export function screeningTexts(result: ScreeningResult): string[] {
  return [
    ...result.profile.reasons,
    ...result.assessment.criteria.map((criterion) => criterion.note),
    result.summary,
    result.candidateFeedback,
  ]
}

export class InclusionService {
  constructor(private readonly ctx: RecruitingContext) {}

  async company() {
    const found = await this.ctx.deps.store.guidance([COMPANY])
    return { company: await this.view(found.get(COMPANY)) }
  }

  async setCompany(viewer: Viewer, body: string) {
    this.ctx.requirePeopleTeam(viewer)
    await this.ctx.deps.store.putGuidance(COMPANY, body, viewer.personId)
    return this.company()
  }

  async ofOpening(viewer: Viewer, openingId: string) {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const found = await this.ctx.deps.store.guidance([COMPANY, openingScope(opening.id)])
    return {
      company: await this.view(found.get(COMPANY)),
      opening: await this.view(found.get(openingScope(opening.id))),
    }
  }

  async setOpening(viewer: Viewer, openingId: string, body: string) {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    this.ctx.requirePeopleTeam(viewer)
    await this.ctx.deps.store.putGuidance(openingScope(opening.id), body, viewer.personId)
    return this.ofOpening(viewer, opening.id)
  }

  async forScreening(openingId: string): Promise<{ company: string | null; opening: string | null }> {
    const found = await this.ctx.deps.store.guidance([COMPANY, openingScope(openingId)])
    return {
      company: found.get(COMPANY)?.body ?? null,
      opening: found.get(openingScope(openingId))?.body ?? null,
    }
  }

  async rejections(viewer: Viewer, openingId: string) {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    this.ctx.requirePeopleTeam(viewer)
    const rejected = await this.ctx.deps.store.listApplications({ openingId: opening.id, status: 'rejected' })
    const names = await this.names(rejected.map((application) => application.rejectedBy))
    const rows = rejected
      .map((application) => ({
        applicationId: application.id,
        candidate: { name: application.candidate.name },
        stage: application.rejectedStage,
        reason: application.rejectionReason,
        score: application.score,
        byAgent: application.rejectedBy === null,
        by: application.rejectedBy ? (names.get(application.rejectedBy) ?? null) : null,
        rejectedAt: application.rejectedAt,
        criteria: application.screening?.assessment.criteria ?? [],
        citesProtected:
          protectedTermsIn([
            application.rejectionReason ?? '',
            ...(application.screening ? screeningTexts(application.screening) : []),
          ]).length > 0,
      }))
      .sort((a, b) => (b.rejectedAt ?? '').localeCompare(a.rejectedAt ?? ''))
    const byStage = new Map<string, { stage: string; byAgent: number; byPerson: number }>()
    for (const row of rows) {
      const key = row.stage ?? 'unknown'
      const entry = byStage.get(key) ?? { stage: key, byAgent: 0, byPerson: 0 }
      if (row.byAgent) entry.byAgent++
      else entry.byPerson++
      byStage.set(key, entry)
    }
    return { rejections: rows, byStage: [...byStage.values()] }
  }

  private async view(entry: GuidanceEntry | undefined) {
    if (!entry) return null
    const names = await this.names([entry.updatedBy])
    return { body: entry.body, updatedBy: names.get(entry.updatedBy) ?? null, updatedAt: entry.updatedAt }
  }

  private async names(ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))]
    const found = await Promise.all(unique.map((id) => this.ctx.deps.core.getPerson(id)))
    return new Map(
      found.flatMap((person) =>
        person ? [[person.id, { id: person.id, name: person.preferredName ?? person.name }] as const] : [],
      ),
    )
  }
}
