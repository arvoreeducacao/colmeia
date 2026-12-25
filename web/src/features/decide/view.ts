import type { Icon } from '@phosphor-icons/react'
import {
  Briefcase,
  ChartLineUp,
  ChatsCircle,
  Clock,
  DoorOpen,
  Ear,
  HourglassMedium,
  Medal,
  Scroll,
  SunHorizon,
  Target,
  Thermometer,
  TrendUp,
} from '@phosphor-icons/react'
import { interpolate, plural } from '../../i18n/format.js'
import { emailRoute, isEmail } from '../admission/emails.js'
import { nameInTitle } from '../admission/view.js'
import { findingTitle, findingWhy } from '../indicators/view.js'
import { exitStepRoute } from '../offboarding/exit-journey.js'
import { policiesMessages } from '../policies/messages.js'
import { noticeWhy, suggestionTitle } from '../policies/view.js'
import { promotionRoute } from '../promotions/api.js'
import type { VerdictRow } from '../recruiting/api/schemas.js'
import { stageInSentence } from '../recruiting/format.js'
import { adjustmentDetail } from '../time/adjustments-page.js'
import type { Decision, DecisionArea, DecisionFact } from './decisions.js'
import { decideMessages as t } from './messages.js'

export type DecisionView = {
  icon: Icon
  title: string
  detail: string | null
  facts: DecisionFact[]
  to: string
  action: string
}

export const areaIcons: Record<DecisionArea, Icon> = {
  openings: Briefcase,
  enter_and_leave: DoorOpen,
  promotions: TrendUp,
  probation: HourglassMedium,
  performance: Target,
  leadership: ChatsCircle,
  climate: Thermometer,
  time_off: SunHorizon,
  time_clock: Clock,
  listening: Ear,
  indicators: ChartLineUp,
  policies: Scroll,
  standout: Medal,
}

const dayMonthFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export function dayMonth(value: string): string {
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
  return Number.isNaN(date.getTime()) ? value : dayMonthFormat.format(date)
}

const sentence = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const firstName = (person: { name: string; preferredName?: string | null }) =>
  person.preferredName ?? person.name

function minutesOf(seconds: number | null): string | null {
  return seconds === null
    ? null
    : interpolate(t.verdict.minutes, { count: Math.max(1, Math.round(seconds / 60)) })
}

export function verdictView(verdict: VerdictRow, openingId: string, icon: Icon): DecisionView {
  const next = verdict.nextLeader
    ? interpolate(t.verdict.withLeader, { name: verdict.nextLeader })
    : stageInSentence(verdict.next)
  const facts: DecisionFact[] = [{ text: t.verdict.suggestion[verdict.suggestion], tone: 'ai' }]
  if (verdict.insider) facts.push({ text: t.verdict.insider })
  if (verdict.total !== null && verdict.met !== null && verdict.total > 0) {
    facts.push({ text: interpolate(t.verdict.met, { met: verdict.met, total: verdict.total }) })
  }
  const length = minutesOf(verdict.durationSeconds)
  facts.push({
    text: [verdict.stage, verdict.startsAt ? dayMonth(verdict.startsAt) : null, length]
      .filter(Boolean)
      .join(' · '),
  })
  return {
    icon,
    title: interpolate(t.verdict.title, { name: verdict.name, next }),
    detail: verdict.reason ? sentence(verdict.reason) : null,
    facts,
    to: `/openings/${openingId}/applications/${verdict.applicationId}`,
    action: t.verdict.action,
  }
}

export function present(decision: Decision): DecisionView {
  const icon = areaIcons[decision.area]
  switch (decision.area) {
    case 'openings': {
      const { opening } = decision
      if ('verdict' in decision) return verdictView(decision.verdict, opening.id, icon)
      return {
        icon,
        title: interpolate(t.openings.title, { title: opening.title, team: opening.team }),
        detail: sentence(decision.summary),
        facts: [{ text: interpolate(t.openings.manager, { name: opening.manager.name }) }],
        to: decision.applicationId
          ? `/openings/${opening.id}/applications/${decision.applicationId}`
          : `/openings/${opening.id}`,
        action: decision.applicationId ? t.openings.answer : t.openings.action,
      }
    }
    case 'enter_and_leave': {
      const { request, step } = decision
      const leaving = request.kind === 'offboarding'
      const to = leaving
        ? exitStepRoute(request.id, step)
        : step && isEmail(step)
          ? emailRoute(request.id, step.key)
          : `/admissions/${request.id}`
      const facts: DecisionFact[] = request.anchorDate
        ? [
            {
              text: interpolate(leaving ? t.admission.leavesOn : t.admission.startsOn, {
                date: dayMonth(request.anchorDate),
              }),
            },
          ]
        : []
      if (!step) {
        return {
          icon,
          title: interpolate(t.admission.plan, { title: request.title }),
          detail: null,
          facts: [{ text: t.admission.planDetail, tone: 'ai' }, ...facts],
          to,
          action: t.admission.approve,
        }
      }
      const deciding = step.status === 'awaiting_approval'
      return {
        icon,
        title: interpolate(t.admission.step, { step: step.definition.name, title: request.title }),
        detail: deciding ? null : step.definition.detail,
        facts: deciding ? [{ text: t.admission.waitingApproval, tone: 'ai' }, ...facts] : facts,
        to,
        action: deciding ? t.admission.decide : t.admission.act,
      }
    }
    case 'promotions': {
      const { request, step } = decision
      const p = t.promotion
      const name = nameInTitle(request.title)
      const kind =
        step === null
          ? ({ title: p.plan, detail: p.planDetail, action: p.open } as const)
          : step.definition.action === 'draft_change'
            ? ({ title: p.proposal, detail: p.proposalDetail, action: p.review } as const)
            : step.definition.action === 'ask_pay'
              ? ({ title: p.pay, detail: p.payDetail, action: p.record } as const)
              : null
      return {
        icon,
        title: kind
          ? interpolate(kind.title, { name })
          : interpolate(t.admission.step, { step: step?.definition.name ?? '', title: request.title }),
        detail: null,
        facts: [
          ...(kind ? [{ text: kind.detail, tone: 'ai' as const }] : []),
          ...(request.anchorDate
            ? [{ text: interpolate(p.startsOn, { date: dayMonth(request.anchorDate) }) }]
            : []),
        ],
        to: promotionRoute(request.id),
        action: kind?.action ?? t.admission.act,
      }
    }
    case 'probation': {
      const { period } = decision
      const name = period.person ? firstName(period.person) : ''
      const position = [period.person?.positionTitle, period.person?.teamName].filter(Boolean).join(', ')
      const facts: DecisionFact[] = []
      if (period.current)
        facts.push({ text: interpolate(t.probation.checkpoint, { day: period.current.day }) })
      if (period.overdue) facts.push({ text: t.probation.overdue, tone: 'risk' })
      if (period.risk) facts.push({ text: t.probation.risk, tone: 'risk' })
      return {
        icon,
        title: interpolate(t.probation.title, { name, date: dayMonth(period.endsOn) }),
        detail:
          [position, period.leader ? interpolate(t.probation.leader, { leader: period.leader.name }) : '']
            .filter(Boolean)
            .join(' · ') || null,
        facts,
        to: '/probation',
        action: t.probation.action,
      }
    }
    case 'performance': {
      if ('proposal' in decision) {
        const { proposal } = decision
        return {
          icon,
          title: interpolate(t.performance.proposalTitle, { year: proposal.year }),
          detail: interpolate(t.performance.proposalDetail, {
            people: plural(proposal.preview.inCycle, t.performance.people),
            sign: dayMonth(proposal.signBy),
          }),
          facts: [{ text: t.performance.proposalMarked, tone: 'ai' }],
          to: '/reviews/cycles',
          action: t.performance.proposalAction,
        }
      }
      return {
        icon,
        title: interpolate(t.performance.calibrationTitle, {
          points: plural(decision.suggestions, t.performance.points),
          cycle: decision.cycle.name,
        }),
        detail: interpolate(t.performance.calibrationDetail, {
          date: dayMonth(decision.cycle.calibrationOn),
        }),
        facts: [{ text: t.performance.calibrationMarked, tone: 'ai' }],
        to: `/reviews/cycles/${decision.cycle.id}`,
        action: t.performance.calibrationAction,
      }
    }
    case 'leadership': {
      const { leader } = decision.leader
      return {
        icon,
        title: leader.teamName
          ? interpolate(t.leadership.quietTitle, { team: leader.teamName, days: decision.days })
          : interpolate(t.leadership.quietTitleNoTeam, { leader: leader.name, days: decision.days }),
        detail: interpolate(t.leadership.quietDetail, {
          leader: leader.name,
          people: plural(decision.people, t.leadership.people),
        }),
        facts: [],
        to: `/leadership/${leader.id}`,
        action: t.leadership.quietAction,
      }
    }
    case 'climate': {
      if ('reading' in decision) {
        const { reading } = decision
        return {
          icon,
          title: interpolate(t.climate.readingTitle, { team: reading.teamName ?? t.climate.company }),
          detail: reading.summary,
          facts: [
            {
              text: interpolate(t.climate.readingNudge, { leader: reading.leader?.name ?? '' }),
              tone: 'ai',
            },
          ],
          to: '/climate',
          action: t.climate.readingAction,
        }
      }
      const { survey } = decision
      return {
        icon,
        title: interpolate(t.climate.title, { name: survey.name }),
        detail: interpolate(t.climate.detail, {
          opens: dayMonth(survey.opensOn),
          closes: dayMonth(survey.closesOn),
        }),
        facts: [{ text: plural(survey.questionCount, t.climate.questions) }],
        to: `/climate/surveys/${survey.id}/edit`,
        action: t.climate.action,
      }
    }
    case 'time_off': {
      if ('toPayroll' in decision) {
        return {
          icon,
          title: plural(decision.toPayroll, t.timeOff.payrollTitle),
          detail: t.timeOff.payrollDetail,
          facts: [],
          to: '/time-off',
          action: t.timeOff.payrollAction,
        }
      }
      const { card } = decision
      const facts: DecisionFact[] = [{ text: plural(card.days, t.timeOff.days) }]
      if (card.check.shortDays.length > 0) facts.push({ text: t.timeOff.short, tone: 'risk' })
      if (card.cltIssues.length > 0) facts.push({ text: t.timeOff.clt, tone: 'risk' })
      return {
        icon,
        title: interpolate(t.timeOff.title, { name: card.name, kind: t.timeOff.kinds[card.kind] }),
        detail: interpolate(t.timeOff.detail, {
          start: dayMonth(card.startDate),
          end: dayMonth(card.endDate),
        }),
        facts,
        to: '/time-off',
        action: t.timeOff.action,
      }
    }
    case 'time_clock': {
      const { adjustment } = decision
      return {
        icon,
        title: interpolate(t.timeClock.title, { name: adjustment.personName }),
        detail: adjustmentDetail(adjustment),
        facts: [{ text: `“${adjustment.reason}”` }],
        to: '/time-clock/adjustments',
        action: t.timeClock.action,
      }
    }
    case 'listening': {
      const { report } = decision
      return {
        icon,
        title: interpolate(t.listening.title, { protocol: report.protocol }),
        detail:
          report.status === 'received'
            ? interpolate(t.listening.received, { date: dayMonth(report.receivedOn) })
            : t.listening.replied,
        facts: [{ text: report.identified ? t.listening.identified : t.listening.anonymous }],
        to: `/listening/reports/${report.id}`,
        action: t.listening.action,
      }
    }
    case 'indicators': {
      const { finding } = decision
      return {
        icon,
        title: findingTitle(finding),
        detail: findingWhy(finding),
        facts: finding.action
          ? [{ text: interpolate(t.indicators.nudge, { leader: finding.action.leader.name }), tone: 'ai' }]
          : [],
        to: '/indicators',
        action: t.indicators.action,
      }
    }
    case 'standout': {
      const { person } = decision
      return {
        icon,
        title: interpolate(t.standout.title, { name: person.name }),
        detail: [person.positionTitle, person.teamName].filter(Boolean).join(' · ') || null,
        facts: [{ text: interpolate(t.standout.marked, { date: dayMonth(person.readAt) }), tone: 'ai' }],
        to: `/people/${person.personId}`,
        action: t.standout.action,
      }
    }
    case 'policies': {
      if ('notice' in decision) {
        const { notice } = decision
        return {
          icon,
          title: interpolate(policiesMessages.notice.title, { policy: notice.title }),
          detail: noticeWhy(notice),
          facts: [{ text: t.policies.notice, tone: 'ai' }],
          to: '/policies',
          action: t.policies.action,
        }
      }
      const { suggestion } = decision
      return {
        icon,
        title: suggestionTitle(suggestion),
        detail: suggestion.examples[0] ?? null,
        facts: [{ text: t.policies.suggestion, tone: 'ai' }],
        to: '/policies',
        action: t.policies.action,
      }
    }
  }
}
