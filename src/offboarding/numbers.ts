import { MIN_GROUP_SIZE } from '../core/groups.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { type FlowEngine, FlowError, localDate } from '../flows/engine.js'
import { groupOf, teamLabels, teamLevel } from '../insights/model.js'
import { isVoluntaryType } from './model.js'
import {
  areasOf,
  countExits,
  currentReasonNames,
  type ExitFact,
  type ExitNumbers,
  isInside,
  type Period,
  sameWindowBefore,
  type TalkState,
  windowOf,
  yearsOf,
} from './numbers-model.js'
import type { ExitReasons } from './reasons.js'
import type { ExitTalks } from './talk.js'
import { RECORD_TALK, readsTalks } from './talk-model.js'

const PURPOSE = 'exit_numbers'

export type NumbersDeskDeps = {
  core: Pick<CoreStore, 'listPeople' | 'listTeams' | 'readFieldOfMany'>
  engine: Pick<FlowEngine, 'stepsWithAction'>
  talks: Pick<ExitTalks, 'reasonsOf'>
  reasons: Pick<ExitReasons, 'names'>
  timeZone: string
  now?: () => Date
}

export class NumbersDesk {
  constructor(private readonly deps: NumbersDeskDeps) {}

  async of(viewer: Viewer, period: Period): Promise<ExitNumbers> {
    if (!readsTalks(viewer.roles))
      throw new FlowError('forbidden', 'only the people team and payroll read the numbers of the exits')
    const { core } = this.deps
    const today = localDate(this.deps.now?.() ?? new Date(), this.deps.timeZone)
    const window = windowOf(period, today)
    const before = sameWindowBefore(window)
    const [people, teams] = await Promise.all([core.listPeople(), core.listTeams()])
    const level = teamLevel(teams)
    const group = groupOf(teams, level)
    const areaOf = ({ teamId }: Person) => (teamId ? (group.get(teamId) ?? null) : null)
    const left = people.filter((person) => isInside(person.endDate, window))
    const previous = people.filter((person) => isInside(person.endDate, before)).map(areaOf)
    const facts = await this.factsOf(viewer, left, areaOf)
    return {
      minimum: MIN_GROUP_SIZE,
      period,
      years: yearsOf(
        people.map((person) => person.endDate),
        today,
      ),
      ...window,
      company: countExits(facts, previous.length, 'company'),
      ...areasOf(facts, previous, teamLabels(level, teams, people)),
    }
  }

  private async factsOf(
    viewer: Viewer,
    left: readonly Person[],
    areaOf: (person: Person) => string | null,
  ): Promise<ExitFact[]> {
    const { core, engine, talks, reasons } = this.deps
    const unread = left.map((person) => ({ area: areaOf(person), voluntary: null, reason: null, talk: null }))
    if (left.length === 0) return []
    const ids = left.map((person) => person.id)
    const steps = await engine.stepsWithAction('offboarding', RECORD_TALK, ids)
    if (left.length < MIN_GROUP_SIZE && steps.size === 0) return unread
    const [types, kept, names, told] = await Promise.all([
      core.readFieldOfMany(viewer, ids, 'exit_type', PURPOSE),
      core.readFieldOfMany(viewer, ids, 'exit_reason', PURPOSE),
      reasons.names(),
      talks.reasonsOf(
        { personId: viewer.personId, purpose: PURPOSE },
        [...steps.values()].map((step) => step.requestId),
      ),
    ])
    const currentName = currentReasonNames(names)
    return left.map((person) => {
      const type = types.get(person.id) ?? null
      const voluntary = type === null ? null : isVoluntaryType(type)
      const step = steps.get(person.id)
      const recorded = step !== undefined && told.has(step.requestId)
      const talk: TalkState | null = !step
        ? null
        : recorded
          ? 'recorded'
          : step.status === 'skipped'
            ? 'left_out'
            : 'missing'
      const reason = (step && told.get(step.requestId)) ?? kept.get(person.id) ?? null
      return {
        area: areaOf(person),
        voluntary,
        reason: reason && currentName(voluntary === false ? 'company' : 'person', reason),
        talk,
      }
    })
  }
}
