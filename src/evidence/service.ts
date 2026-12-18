import type { ReviewEvidence } from '../conversations/service.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import type { Reader } from '../security/audit.js'
import {
  companyInputSchema,
  type EvidenceSourceId,
  type EvidenceSourcesView,
  evidenceSources,
  teamInputSchema,
  type WorkItem,
} from './model.js'
import { COMPANY_SCOPE, type EvidenceSourcesStore, leaderScope } from './store.js'
import type { WorkReader } from './work.js'

export class EvidenceSourcesError extends Error {
  constructor(readonly code: 'forbidden') {
    super(code)
    this.name = 'EvidenceSourcesError'
  }
}

const leadingStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])
const MAX_WORK_ITEMS = 40

export type EvidenceSourcesDeps = {
  store: EvidenceSourcesStore
  core: Pick<CoreStore, 'getPerson' | 'directReports'>
  slackAvailable: () => boolean
  readers: readonly WorkReader[]
  log?: (message: string) => void
}

export class EvidenceSourcesService {
  constructor(private readonly deps: EvidenceSourcesDeps) {}

  async available(): Promise<Record<EvidenceSourceId, boolean>> {
    const readerOn = async (source: WorkItem['source']) => {
      const reader = this.deps.readers.find((candidate) => candidate.source === source)
      if (!reader) return false
      try {
        return await reader.available()
      } catch {
        return false
      }
    }
    const [github, propolis] = await Promise.all([readerOn('github'), readerOn('propolis')])
    return { zumzum: true, slack: this.deps.slackAvailable(), github, propolis }
  }

  private async leads(personId: string): Promise<boolean> {
    const reports = await this.deps.core.directReports(personId)
    return reports.some((report) => leadingStatuses.has(report.status))
  }

  async view(viewer: Viewer): Promise<EvidenceSourcesView> {
    const scope = leaderScope(viewer.personId)
    const [available, choices, leads] = await Promise.all([
      this.available(),
      this.deps.store.get([COMPANY_SCOPE, scope]),
      this.leads(viewer.personId),
    ])
    return {
      available,
      company: {
        sources: choices.get(COMPANY_SCOPE)?.sources ?? [...evidenceSources],
        editable: viewer.roles.includes('people_team'),
      },
      team: leads ? { sources: choices.get(scope)?.sources ?? null, editable: true } : null,
    }
  }

  async setCompany(viewer: Viewer, raw: unknown): Promise<EvidenceSourcesView> {
    if (!viewer.roles.includes('people_team')) throw new EvidenceSourcesError('forbidden')
    const { sources } = companyInputSchema.parse(raw)
    await this.deps.store.set(COMPANY_SCOPE, sources, viewer.personId)
    return this.view(viewer)
  }

  async setTeam(viewer: Viewer, raw: unknown): Promise<EvidenceSourcesView> {
    if (!(await this.leads(viewer.personId))) throw new EvidenceSourcesError('forbidden')
    const { sources } = teamInputSchema.parse(raw)
    const scope = leaderScope(viewer.personId)
    if (sources === null) await this.deps.store.clear(scope)
    else await this.deps.store.set(scope, sources, viewer.personId)
    return this.view(viewer)
  }

  async sourcesFor(person: Pick<Person, 'leaderId'>): Promise<Set<EvidenceSourceId>> {
    const scopes = person.leaderId ? [leaderScope(person.leaderId), COMPANY_SCOPE] : [COMPANY_SCOPE]
    const choices = await this.deps.store.get(scopes)
    const chosen = scopes.map((scope) => choices.get(scope)).find(Boolean)
    return new Set(chosen?.sources ?? evidenceSources)
  }

  async workOf(
    person: Person,
    sources: Set<EvidenceSourceId>,
    from: string,
    to: string,
  ): Promise<WorkItem[]> {
    const lists = await Promise.all(
      this.deps.readers
        .filter((reader) => sources.has(reader.source))
        .map(async (reader) => {
          try {
            return await reader.workOf(person, from, to)
          } catch (error) {
            this.deps.log?.(
              `${reader.source} work of a person not read: ${error instanceof Error ? error.message : 'unknown'}`,
            )
            return []
          }
        }),
    )
    return lists
      .flat()
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, MAX_WORK_ITEMS)
  }
}

export function gatherEvidence(
  conversations: ReviewEvidenceSource,
  sources: EvidenceSourcesService,
  core: Pick<CoreStore, 'getPerson'>,
): ReviewEvidenceSource {
  return {
    participantsOf: (ids) => conversations.participantsOf(ids),
    async reviewEvidenceOf(
      reader: Reader,
      personId: string,
      from: string,
      to: string,
    ): Promise<ReviewEvidence> {
      const person = await core.getPerson(personId)
      const [base, chosen] = await Promise.all([
        conversations.reviewEvidenceOf(reader, personId, from, to),
        person ? sources.sourcesFor(person) : Promise.resolve(new Set<EvidenceSourceId>(evidenceSources)),
      ])
      const work = person ? await sources.workOf(person, chosen, from, to) : []
      return {
        ...base,
        meetings: chosen.has('zumzum') ? base.meetings : [],
        feedbacks: base.feedbacks.filter((feedback) =>
          chosen.has(feedback.channel === 'chat' ? 'slack' : 'zumzum'),
        ),
        work,
      }
    },
  }
}
