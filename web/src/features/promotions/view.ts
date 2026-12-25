import { formatCalendarDate, interpolate, normalize } from '../../i18n/format.js'
import type { Status } from '../../ui/status-dot.js'
import type { AdmissionRequest, StepView } from '../admission/api.js'
import { byAction } from '../admission/view.js'
import type { PromotionData, PromotionDetails } from './api.js'
import { messages } from './messages.js'

const t = messages

type Names = PromotionDetails['fromNames']

export function roleLabel(names: Pick<Names, 'position' | 'seniority'>): string | null {
  const { position, seniority } = names
  if (!position) return seniority
  if (!seniority || normalize(position).includes(normalize(seniority))) return position
  return `${position} ${seniority}`
}

export type Move = { field: 'position' | 'team' | 'leader'; from: string; to: string }

export function movesOf({ from, to, fromNames, toNames }: PromotionDetails): Move[] {
  if (!to || !toNames) return []
  const none = t.change.none
  const moves: Move[] = []
  const seniority = to.seniorityId !== undefined && (from.seniorityId ?? null) !== to.seniorityId
  if (from.positionId !== to.positionId || seniority)
    moves.push({
      field: 'position',
      from: roleLabel(fromNames) ?? none.position,
      to: roleLabel(toNames) ?? none.position,
    })
  if (from.teamId !== to.teamId)
    moves.push({ field: 'team', from: fromNames.team ?? none.team, to: toNames.team ?? none.team })
  if (from.leaderId !== to.leaderId)
    moves.push({ field: 'leader', from: fromNames.leader ?? none.leader, to: toNames.leader ?? none.leader })
  return moves
}

const entered = ({ status }: Pick<PromotionDetails, 'status'>) => status === 'applied' || status === 'done'

export function changeTitle(details: PromotionDetails): string {
  const { name } = details.person
  const [main] = movesOf(details)
  const forms = main ? t.title[main.field] : details.payChange ? t.title.pay : null
  if (!forms || !details.effectiveDate) return interpolate(t.title.unknown, { name })
  return interpolate(entered(details) ? forms.past : forms.next, {
    name,
    to: main?.to ?? '',
    date: formatCalendarDate(details.effectiveDate),
  })
}

export function shortTitle(details: PromotionDetails): string {
  const [main] = movesOf(details)
  return main ? `${details.person.name} · ${main.to}` : details.person.name
}

export type Stage =
  | 'planning'
  | 'plan'
  | 'drafting'
  | 'proposal'
  | 'leadership'
  | 'approved'
  | 'applied'
  | 'done'
  | 'cancelled'
  | 'failed'

export function stageOf({ view, details }: PromotionData): Stage {
  if (view.request.status === 'planning') return 'planning'
  if (view.request.status === 'awaiting_plan_approval') return 'plan'
  if (details.status !== 'proposal') return details.status
  return byAction(view.steps, 'draft_change')?.status === 'awaiting_approval' ? 'proposal' : 'drafting'
}

export function stageText(data: PromotionData): string {
  const { details } = data
  return interpolate(t.ask.stage[stageOf(data)], {
    leader: details.leadership?.name ?? t.ask.leadership,
    name: details.person.name,
    date: details.effectiveDate ? formatCalendarDate(details.effectiveDate) : '',
  })
}

export const isClosed = (stage: Stage) => stage === 'done' || stage === 'cancelled' || stage === 'failed'

export type RequestState = { status: Status; text: string }

export function requestState(request: AdmissionRequest, today: string): RequestState {
  const s = t.stages
  if (request.status === 'failed') return { status: 'risk', text: s.failed }
  if (request.status === 'cancelled') return { status: 'idle', text: s.cancelled }
  if (request.status === 'done') return { status: 'ok', text: s.done }
  if (request.status === 'planning') return { status: 'agent', text: s.planning }
  if (request.status === 'awaiting_plan_approval') return { status: 'warn', text: s.people_team }
  const [waiting] = request.waitingSteps
  if (waiting && waiting.owner !== 'agent' && waiting.owner !== 'person')
    return { status: 'warn', text: s[waiting.owner] }
  if (!request.anchorDate) return { status: 'agent', text: s.drafting }
  return request.anchorDate > today
    ? { status: 'ok', text: s.approved }
    : { status: 'agent', text: s.applied }
}

export function chipOf(data: PromotionData): RequestState {
  const s = t.stages
  const stage = stageOf(data)
  switch (stage) {
    case 'planning':
    case 'drafting':
      return { status: 'agent', text: s[stage] }
    case 'plan':
    case 'proposal':
      return { status: 'warn', text: s.people_team }
    case 'leadership':
      return { status: 'warn', text: s.leader }
    case 'applied':
      return byAction(data.view.steps, 'ask_pay')?.status === 'awaiting_approval'
        ? { status: 'warn', text: s.payroll }
        : { status: 'ok', text: s.applied }
    case 'approved':
      return { status: 'ok', text: s.approved }
    case 'done':
      return { status: 'ok', text: s.done }
    case 'cancelled':
      return { status: 'idle', text: s.cancelled }
    case 'failed':
      return { status: 'risk', text: s.failed }
  }
}

export type StepState = 'done' | 'skipped' | 'current' | 'next'

export function followingSteps(
  steps: readonly StepView[],
  pays = true,
): { step: StepView; state: StepState }[] {
  const elsewhere = ['draft_change', 'ask_leadership', ...(pays ? [] : ['ask_pay'])]
  return [...steps]
    .sort((a, b) => a.position - b.position)
    .filter((step) => !elsewhere.includes(step.definition.action ?? ''))
    .map((step) => ({
      step,
      state:
        step.status === 'done'
          ? 'done'
          : step.status === 'skipped'
            ? 'skipped'
            : step.status === 'pending'
              ? 'next'
              : 'current',
    }))
}

export type Approver = {
  key: 'people' | 'leadership' | 'payroll'
  id: string | null
  name: string
  you: boolean
  state: 'done' | 'current' | 'next'
}

export type Decision =
  | { kind: 'draft' }
  | { kind: 'proposal'; stepKey: string }
  | { kind: 'leadership'; stepKey: string; instead: boolean }

export function decisionOf({ view, details }: PromotionData): Decision | null {
  if (view.request.status === 'awaiting_plan_approval') return view.canDecidePlan ? { kind: 'draft' } : null
  const waiting = view.steps.find((step) => step.status === 'awaiting_approval' && step.canDecide)
  if (waiting?.definition.action === 'draft_change') return { kind: 'proposal', stepKey: waiting.key }
  if (waiting?.definition.action === 'ask_leadership' && details.leadershipDecision !== 'none')
    return { kind: 'leadership', stepKey: waiting.key, instead: details.leadershipDecision === 'instead' }
  return null
}

export function approversOf(
  data: PromotionData,
  viewer: { id: string; name: string; payroll: boolean },
): Approver[] {
  const { view, details } = data
  const f = t.footer
  const decision = decisionOf(data)
  const stage = stageOf(data)
  const pay = byAction(view.steps, 'ask_pay')
  const passed = stage !== 'planning' && stage !== 'plan' && stage !== 'drafting' && stage !== 'proposal'
  const approvers: Approver[] = [
    {
      key: 'people',
      id: details.approvedBy?.id ?? null,
      name: details.approvedBy?.name ?? f.people,
      you:
        decision?.kind === 'draft' || decision?.kind === 'proposal' || details.approvedBy?.id === viewer.id,
      state: passed ? 'done' : 'current',
    },
    {
      key: 'leadership',
      id: details.leadership?.id ?? null,
      name: details.leadership?.name ?? f.leadership,
      you: details.leadership?.id === viewer.id,
      state: stage === 'leadership' ? 'current' : passed ? 'done' : 'next',
    },
  ]
  if (details.payChange && pay)
    approvers.push({
      key: 'payroll',
      id: null,
      name: f.payroll,
      you: viewer.payroll,
      state: pay.status === 'done' ? 'done' : pay.status === 'awaiting_approval' ? 'current' : 'next',
    })
  return approvers.map((approver) =>
    approver.you ? { ...approver, id: viewer.id, name: viewer.name } : approver,
  )
}

export function bandPlace(
  value: number,
  low: number,
  high: number,
): { left: number; place: 'in' | 'under' | 'over' } {
  if (value < low) return { left: 0, place: 'under' }
  if (value > high) return { left: 100, place: 'over' }
  return { left: high === low ? 50 : ((value - low) / (high - low)) * 100, place: 'in' }
}

export const requestTextOf = (text: string, date: string | null) =>
  [text.trim(), date ? interpolate(t.propose.dateLine, { date: formatCalendarDate(date, 'long') }) : '']
    .filter(Boolean)
    .join('\n')
