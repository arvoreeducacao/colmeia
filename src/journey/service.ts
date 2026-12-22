import { JOURNEY_EMAIL } from '../admission/journey-starter.js'
import { type BookedMeeting, recordOutputSchema } from '../admission/model.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { type FlowEngine, FlowError, localDate } from '../flows/engine.js'
import { type FlowRequest, type FlowStep, scheduledEmail } from '../flows/model.js'
import { isPeopleTeam } from '../flows/policy.js'
import type { BoardRow, JourneyContent, JourneyConversation, OwnJourney, PersonJourney } from './contract.js'
import { phaseOfRequest, phaseOn } from './model.js'

export type ProbationDates = { id: string; conversations: JourneyConversation[] }

export type JourneyBoardDeps = {
  engine: Pick<FlowEngine, 'list' | 'openWithSteps' | 'view' | 'ofPerson'>
  core: Pick<CoreStore, 'getPerson' | 'listPeople' | 'listPositions'>
  contentsOf(personIds: readonly string[]): Promise<Map<string, JourneyContent[]>>
  probationOf(personIds: readonly string[]): Promise<Map<string, ProbationDates>>
  meetingsOf(request: FlowRequest): Promise<BookedMeeting[]>
  now?: () => Date
  timeZone?: string
}

const ADMISSION = 'admission'

const emailsToRead = (steps: readonly (FlowStep & { canDecide: boolean })[]) =>
  steps
    .filter(
      (step) =>
        step.definition.action === JOURNEY_EMAIL && step.status === 'awaiting_approval' && step.canDecide,
    )
    .map((step) => ({
      key: step.key,
      name: step.definition.name,
      dueDate: step.dueDate,
      scheduled: scheduledEmail(step.definition),
    }))

const decisionsIn = (steps: readonly (FlowStep & { canDecide: boolean })[]) =>
  steps.filter(
    (step) =>
      step.definition.action !== JOURNEY_EMAIL && step.status === 'awaiting_approval' && step.canDecide,
  ).length

function proposedPosition(steps: readonly FlowStep[]): string | null {
  const step = steps.find((candidate) => candidate.definition.action === 'draft_record')
  const parsed = recordOutputSchema.safeParse(step?.output ?? {})
  return parsed.success ? parsed.data.record.positionId : null
}

const briefName = (person: { name: string; preferredName: string | null }) =>
  person.preferredName ?? person.name

export class JourneyBoard {
  constructor(private readonly deps: JourneyBoardDeps) {}

  private get timeZone() {
    return this.deps.timeZone ?? 'America/Sao_Paulo'
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))()
  }

  private today() {
    return localDate(this.now(), this.timeZone)
  }

  async board(viewer: Viewer): Promise<BoardRow[]> {
    const [requests, open, people, positions] = await Promise.all([
      this.deps.engine.list(viewer, { kind: ADMISSION }),
      this.deps.engine.openWithSteps(viewer),
      this.deps.core.listPeople(),
      this.deps.core.listPositions(),
    ])
    const today = this.today()
    const stepsOf = new Map(open.map((request) => [request.id, request.steps]))
    const positionOf = new Map(people.map((person) => [person.id, person.positionId]))
    const titles = new Map(positions.map((position) => [position.id, position.title]))
    const phases = new Map(requests.map((request) => [request.id, phaseOfRequest(request, today)]))
    const arrived = isPeopleTeam(viewer)
      ? requests.flatMap((request) => {
          const phase = phases.get(request.id)
          return request.personId && phase && phase !== 'before' ? [request.personId] : []
        })
      : []
    const [contents, probation] = await Promise.all([
      this.deps.contentsOf(arrived),
      this.deps.probationOf(arrived),
    ])
    return requests.map((request) => {
      const steps = stepsOf.get(request.id) ?? []
      const positionId =
        (request.personId ? positionOf.get(request.personId) : null) ?? proposedPosition(steps)
      const own = request.personId ? contents.get(request.personId) : undefined
      return {
        id: request.id,
        kind: request.kind,
        title: request.title,
        personId: request.personId,
        status: request.status,
        anchorDate: request.anchorDate,
        error: request.error,
        createdAt: request.createdAt,
        closedAt: request.closedAt,
        waitingOn: request.waitingOn,
        waitingSteps: request.waitingSteps,
        position: positionId ? (titles.get(positionId) ?? null) : null,
        phase: phases.get(request.id) ?? null,
        emails: emailsToRead(steps),
        decisions: decisionsIn(steps),
        contents: own?.length
          ? { seen: own.filter((content) => content.state === 'done').length, total: own.length }
          : null,
        conversations: (request.personId && probation.get(request.personId)?.conversations) || [],
      }
    })
  }

  async ofRequest(viewer: Viewer, requestId: string): Promise<PersonJourney> {
    const { request } = await this.deps.engine.view(viewer, requestId)
    if (request.kind !== ADMISSION) throw new FlowError('not_found', 'request not found')
    const phase = phaseOfRequest(request, this.today())
    if (!isPeopleTeam(viewer) || !request.personId) return { phase, contents: null, probation: null }
    const [contents, probation] = await Promise.all([
      this.deps.contentsOf([request.personId]),
      this.deps.probationOf([request.personId]),
    ])
    return {
      phase,
      contents: contents.get(request.personId) ?? [],
      probation: probation.get(request.personId) ?? null,
    }
  }

  private async agendaOf(personId: string): Promise<OwnJourney['agenda']> {
    const request = (await this.deps.engine.ofPerson(ADMISSION, personId)).find(
      (candidate) => candidate.status !== 'cancelled',
    )
    if (!request) return []
    const today = this.today()
    const meetings = (await this.deps.meetingsOf(request))
      .filter((meeting) => localDate(new Date(meeting.startsAt), this.timeZone) >= today)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    return Promise.all(
      meetings.map(async (meeting) => {
        const host = await this.deps.core.getPerson(meeting.hostId)
        return {
          key: meeting.key,
          title: meeting.title,
          startsAt: meeting.startsAt,
          host: host ? briefName(host) : null,
        }
      }),
    )
  }

  async mine(viewer: Viewer): Promise<OwnJourney> {
    const person = await this.deps.core.getPerson(viewer.personId)
    if (!person) throw new FlowError('not_found', 'person not found')
    const phase = person.startDate ? phaseOn(person.startDate, this.today()) : null
    const [contents, probation, leader, agenda] = await Promise.all([
      this.deps.contentsOf([person.id]),
      phase ? this.deps.probationOf([person.id]) : null,
      person.leaderId ? this.deps.core.getPerson(person.leaderId) : null,
      phase ? this.agendaOf(person.id) : [],
    ])
    return {
      name: briefName(person),
      leader: leader ? briefName(leader) : null,
      startDate: person.startDate,
      phase,
      contents: contents.get(person.id) ?? [],
      conversations: (probation?.get(person.id)?.conversations ?? [])
        .filter((item) => !item.held && item.status !== 'closed' && item.status !== 'missed')
        .map((item) => ({ day: item.day, dueOn: item.dueOn, answered: item.personAnswered })),
      agenda,
    }
  }

  async onJourney(personId: string): Promise<boolean> {
    const person = await this.deps.core.getPerson(personId)
    return Boolean(person?.startDate && phaseOn(person.startDate, this.today()))
  }
}
