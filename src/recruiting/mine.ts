import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { Stage } from '../flows/types.js'
import { handleError } from './api.js'
import type { RecruitingContext } from './context.js'
import type { RecruitingStore, StageCount } from './store.js'
import type { Application, ApplicationEvent, Opening } from './types.js'
import { type InterviewVerdictWait, type RecruitingViews, viewStatusOf, waitingVerdicts } from './views.js'

const PURPOSE = 'leader_openings'
const ACTIVITY_SHOWN = 8
const ACTIVITY_TYPES = ['interview_verdict', 'moved', 'screened', 'hired']

type Named = Application & { candidate: { name: string } }
export type OpeningGroup = 'open' | 'with_people_team' | 'closed'

type ActivityItem = {
  id: string
  kind: 'interview_verdict' | 'moved' | 'hired' | 'screened' | 'requested'
  at: string
  openingTitle: string
  name: string | null
  stage: string | null
  count: number | null
}

const groupOf = (opening: Opening): OpeningGroup => {
  const status = viewStatusOf(opening.status)
  return status === 'draft' ? 'with_people_team' : status
}

const isMine = (viewer: Viewer, opening: Opening) =>
  opening.hiringManagerId === viewer.personId || opening.requestedBy === viewer.personId

function reached(opening: Opening, counts: StageCount[]): number[] {
  const position = (stage: string, status: string) =>
    status === 'hired'
      ? opening.stages.length - 1
      : Math.max(
          0,
          opening.stages.findIndex((s) => s.key === stage),
        )
  return opening.stages.map((_, index) =>
    counts
      .filter((c) => c.status !== 'withdrawn' && position(c.stage, c.status) >= index)
      .reduce((sum, c) => sum + c.count, 0),
  )
}

const activeAt = (counts: StageCount[], stage: string) =>
  counts.filter((c) => c.stage === stage && c.status === 'active').reduce((sum, c) => sum + c.count, 0)

export class LeaderOpenings {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly store: RecruitingStore,
    private readonly core: CoreStore,
    private readonly views: RecruitingViews,
  ) {}

  private since(): Date {
    const offset = this.ctx.hours.utcOffsetMinutes * 60_000
    const local = new Date(this.ctx.now().getTime() + offset)
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 1) - offset)
  }

  private async nameOf(id: string | null): Promise<string | null> {
    if (!id) return null
    const person = await this.core.getPerson(id)
    return person ? (person.preferredName ?? person.name) : null
  }

  private async reading(viewer: Viewer, wait: InterviewVerdictWait, opening: Opening) {
    const found = await this.views.readingFor(viewer, wait.application.id, wait.stage.key, PURPOSE)
    return {
      openingId: opening.id,
      openingTitle: opening.title,
      applicationId: wait.application.id,
      name: wait.application.candidate.name,
      stage: wait.stage.name,
      next: wait.next.name,
      nextIsYou: wait.next.owner === 'leader' && opening.hiringManagerId === viewer.personId,
      decider: wait.stage.owner === 'leader' ? ('leader' as const) : ('people_team' as const),
      suggestion: wait.suggestion,
      reason: wait.reason,
      at: wait.at,
      startsAt: found?.startsAt ?? wait.at,
      durationSeconds: found?.durationSeconds ?? null,
      summary: found?.reading.summary ?? null,
      met: found ? found.met : null,
      total: found ? found.total : null,
    }
  }

  private activity(
    opening: Opening,
    events: ApplicationEvent[],
    byId: Map<string, Named>,
    since: Date,
  ): ActivityItem[] {
    const recent = events.filter((event) => Date.parse(event.occurredAt) >= since.getTime())
    const stageName = (key: unknown) => opening.stages.find((stage) => stage.key === key)?.name ?? null
    const items: ActivityItem[] = recent.flatMap((event) => {
      const application = byId.get(event.applicationId)
      if (!application) return []
      if (event.type !== 'interview_verdict' && event.type !== 'moved' && event.type !== 'hired') return []
      return [
        {
          id: event.id,
          kind: event.type,
          at: event.occurredAt,
          openingTitle: opening.title,
          name: application.candidate.name,
          stage: stageName(event.type === 'moved' ? event.data.to : event.data.stage),
          count: null,
        },
      ]
    })
    const screened = recent.filter((event) => event.type === 'screened')
    if (screened.length > 0) {
      items.push({
        id: `screened:${opening.id}`,
        kind: 'screened',
        at:
          screened
            .map((event) => event.occurredAt)
            .sort()
            .at(-1) ?? '',
        openingTitle: opening.title,
        name: null,
        stage: stageName(opening.stages[0]?.key),
        count: screened.length,
      })
    }
    return items
  }

  async list(viewer: Viewer) {
    const openings = (await this.ctx.visibleOpenings(viewer)).filter((opening) => isMine(viewer, opening))
    const counts = await this.store.stageCounts(openings.map((opening) => opening.id))
    const since = this.since()
    const rows = await Promise.all(
      openings.map(async (opening) => {
        const stageCounts = counts.get(opening.id) ?? []
        const applications =
          opening.status === 'open' ? await this.store.listApplications({ openingId: opening.id }) : []
        const waits = await waitingVerdicts(this.store, opening, applications)
        const events =
          opening.status === 'open'
            ? await this.store.listOpeningEvents(opening.id, { types: ACTIVITY_TYPES, limit: 60 })
            : []
        const byId = new Map(applications.map((application) => [application.id, application]))
        return {
          opening,
          waits,
          row: {
            id: opening.id,
            title: opening.title,
            team: opening.teamName ?? null,
            group: groupOf(opening),
            status: opening.status,
            createdAt: opening.createdAt,
            openedAt: opening.publishedAt,
            closedAt: opening.closedAt,
            applications: stageCounts
              .filter((count) => count.status !== 'withdrawn')
              .reduce((sum, count) => sum + count.count, 0),
            hired: stageCounts
              .filter((count) => count.status === 'hired')
              .reduce((sum, count) => sum + count.count, 0),
            stages: opening.stages.map((stage) => ({
              key: stage.key,
              name: stage.name,
              owner: stage.owner,
              active: activeAt(stageCounts, stage.key),
            })),
            newReadings: waits.length,
          },
          activity: this.activity(opening, events, byId, since),
        }
      }),
    )
    const waits = rows
      .flatMap(({ opening, waits }) => waits.map((wait) => ({ opening, wait })))
      .sort((a, b) => b.wait.at.localeCompare(a.wait.at))
    const latest = waits[0] ? await this.reading(viewer, waits[0].wait, waits[0].opening) : null
    const requested = openings
      .filter(
        (opening) =>
          opening.requestedBy === viewer.personId && Date.parse(opening.createdAt) >= since.getTime(),
      )
      .map(
        (opening): ActivityItem => ({
          id: `requested:${opening.id}`,
          kind: 'requested',
          at: opening.createdAt,
          openingTitle: opening.title,
          name: null,
          stage: null,
          count: null,
        }),
      )
    return {
      openings: rows.map(({ row }) => row),
      newReadings: waits.length,
      latest,
      activity: [...rows.flatMap(({ activity }) => activity), ...requested]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, ACTIVITY_SHOWN),
    }
  }

  async opening(viewer: Viewer, id: string) {
    const opening = await this.ctx.requireOpening(viewer, id)
    await this.ctx.requireInTeam(viewer, opening)
    const [counts, applications, events] = await Promise.all([
      this.store.stageCounts([id]),
      this.store.listApplications({ openingId: id }),
      this.store.listOpeningEvents(id, { types: ACTIVITY_TYPES, limit: 60 }),
    ])
    const stageCounts = counts.get(id) ?? []
    const funnel = reached(opening, stageCounts)
    const waits = await waitingVerdicts(this.store, opening, applications)
    const waiting = new Set(waits.map((wait) => wait.application.id))
    const active = applications.filter(
      (application) => application.status === 'active' && !waiting.has(application.id),
    )
    const interviewAt = async (application: Named, stage: Stage) => {
      const interviews = await this.store.listInterviews(application.id)
      return (
        interviews.find((interview) => interview.stage === stage.key && interview.status === 'scheduled')
          ?.startsAt ?? null
      )
    }
    const enteredAt = (applicationId: string, stage: string) =>
      events.findLast(
        (event) => event.applicationId === applicationId && event.type === 'moved' && event.data.to === stage,
      )?.occurredAt ?? null
    const stageOf = (application: Named) => opening.stages.find((stage) => stage.key === application.stage)
    const withYou = await Promise.all(
      active
        .filter((application) => stageOf(application)?.owner === 'leader')
        .map(async (application) => {
          const stage = stageOf(application) as Stage
          const index = opening.stages.indexOf(stage)
          const previous = opening.stages
            .slice(0, index)
            .reverse()
            .find((item) => item.schedulesInterview && item.owner !== 'agent')
          const read = previous
            ? await this.views.readingFor(viewer, application.id, previous.key, PURPOSE)
            : null
          return {
            applicationId: application.id,
            name: application.candidate.name,
            interviewAt: await interviewAt(application, stage),
            enteredAt: enteredAt(application.id, stage.key),
            previous: previous && read ? { stage: previous.name, met: read.met, total: read.total } : null,
          }
        }),
    )
    const withPeopleTeam = await Promise.all(
      active
        .filter((application) => {
          const stage = stageOf(application)
          return stage?.owner === 'people_team' && stage.schedulesInterview
        })
        .map(async (application) => ({
          applicationId: application.id,
          name: application.candidate.name,
          stage: stageOf(application)?.name ?? '',
          interviewAt: await interviewAt(application, stageOf(application) as Stage),
        })),
    )
    const peopleStage = opening.stages.find(
      (stage) => stage.owner === 'people_team' && stage.schedulesInterview,
    )
    const byId = new Map(applications.map((application) => [application.id, application]))
    return {
      id: opening.id,
      title: opening.title,
      team: opening.teamName ?? null,
      group: groupOf(opening),
      status: opening.status,
      openedAt: opening.publishedAt,
      createdAt: opening.createdAt,
      headcount: opening.headcount,
      requestedBy: { id: opening.requestedBy, name: await this.nameOf(opening.requestedBy) },
      peoplePartner: opening.peoplePartnerId
        ? { id: opening.peoplePartnerId, name: await this.nameOf(opening.peoplePartnerId) }
        : null,
      workplace: opening.draft
        ? { mode: opening.draft.workplace.mode, city: opening.draft.workplace.city }
        : null,
      stages: opening.stages.map((stage, index) => ({
        key: stage.key,
        name: stage.name,
        owner: stage.owner,
        count: funnel[index] ?? 0,
      })),
      newReadings: await Promise.all(waits.map((wait) => this.reading(viewer, wait, opening))),
      withYou,
      withPeopleTeam: { stage: peopleStage?.name ?? null, people: withPeopleTeam },
      activity: this.activity(opening, events, byId, this.since())
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, ACTIVITY_SHOWN),
    }
  }
}

export function createLeaderOpeningRoutes(mine: LeaderOpenings): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })
  api.get('/', async (c) => c.json(await mine.list(c.get('viewer'))))
  api.get('/:id', async (c) => c.json(await mine.opening(c.get('viewer'), c.req.param('id'))))
  return api
}
