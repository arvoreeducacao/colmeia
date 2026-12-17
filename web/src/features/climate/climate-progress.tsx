import { Check, Clock, WarningCircle } from '@phosphor-icons/react'
import { MIN_GROUP_SIZE } from '../../../../src/core/groups.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { localToday } from '../../ui/date.js'
import { HelpTip } from '../../ui/help-tip.js'
import { AiMark } from './ai-mark.js'
import type { GroupParticipation, SurveyDetail, SurveyResults } from './climate-api.js'
import { climateMessages } from './climate-messages.js'
import { groupName, orderGroups } from './climate-results.js'

const text = climateMessages.survey

export const dayOf = (timestamp: string) => localToday(new Date(timestamp))

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

export function closedEarly(survey: Pick<SurveyDetail, 'closedAt' | 'closesOn'>): number | null {
  if (!survey.closedAt) return null
  const early = daysBetween(dayOf(survey.closedAt), survey.closesOn)
  return early >= 0 ? early : null
}

export type ResultState = 'shown' | 'left_out' | 'missing' | 'none'

export type ParticipationRow = GroupParticipation & {
  depth: number
  state: ResultState
  missing: number
}

export function participationRows(results: SurveyResults): ParticipationRow[] {
  const list = results.participation
  const keys = new Set(list.map((item) => item.key))
  const parentOf = (item: GroupParticipation) =>
    item.key === 'company'
      ? null
      : item.team?.parentId && keys.has(item.team.parentId)
        ? item.team.parentId
        : 'company'
  const sameAsChild = (item: GroupParticipation) =>
    list.some((other) => parentOf(other) === item.key && other.invited === item.invited)
  const shown = new Set(results.groups.map((group) => group.key))
  const min = results.minGroupSize
  const open = results.survey.status === 'open'
  return orderGroups(list.filter((item) => !sameAsChild(item))).map(({ group, depth }) => {
    const missing = Math.max(0, min - group.answered)
    const state: ResultState = shown.has(group.key)
      ? 'shown'
      : missing === 0
        ? 'left_out'
        : open
          ? 'missing'
          : 'none'
    return { ...group, depth, state, missing }
  })
}

const share = (answered: number, invited: number) =>
  invited > 0 ? Math.round((answered / invited) * 100) : 0

export function statusParts(survey: SurveyDetail) {
  const { answered, answering, waiting, unreachable } = survey.counts
  const parts = text.progress.parts
  const closed = survey.status === 'closed'
  return [
    { key: 'answered', count: answered, label: plural(answered, parts.answered) },
    { key: 'answering', count: closed ? 0 : answering, label: plural(answering, parts.answering) },
    {
      key: 'waiting',
      count: closed ? survey.counts.invited - answered - unreachable : waiting,
      label: closed
        ? plural(survey.counts.invited - answered - unreachable, parts.missed)
        : plural(waiting, parts.waiting),
    },
    { key: 'unreachable', count: unreachable, label: plural(unreachable, parts.unreachable) },
  ].filter((part) => part.count > 0)
}

function stateLabel(row: ParticipationRow): string {
  const p = text.progress
  if (row.state === 'shown') return p.shown
  if (row.state === 'left_out') return p.leftOut
  if (row.state === 'missing') return plural(row.missing, p.missing)
  return p.none
}

export function Participation({ survey, results }: { survey: SurveyDetail; results: SurveyResults | null }) {
  const p = text.progress
  const { answered, invited } = survey.counts
  const min = results?.minGroupSize ?? MIN_GROUP_SIZE
  const parts = statusParts(survey)
  const rows = results ? participationRows(results) : []
  return (
    <section className="e-card cl-part" aria-labelledby="cl-part-title">
      <h2 className="cl-group-h" id="cl-part-title">
        {p.title}
      </h2>
      <div className="cl-part-head">
        <b className="cl-part-number e-num">{interpolate(p.answered, { answered, invited })}</b>
        <span>{p.answeredWord}</span>
        <HelpTip label={p.ruleLabel} text={interpolate(p.rule, { min })} />
        <span className="cl-part-share e-num e-muted">
          {interpolate(p.share, { percent: share(answered, invited) })}
        </span>
      </div>
      <span
        className="cl-part-bar"
        role="img"
        aria-label={interpolate(p.barLabel, { parts: parts.map((part) => part.label).join(', ') })}
      >
        {parts.map((part) => (
          <i key={part.key} className={`cl-part-${part.key}`} style={{ flexGrow: part.count }} />
        ))}
      </span>
      <ul className="cl-part-legend" aria-hidden="true">
        {parts.map((part) => (
          <li key={part.key}>
            <i className={`cl-key cl-part-${part.key}`} />
            {part.label}
          </li>
        ))}
      </ul>
      {rows.length > 0 ? (
        <table className="e-tbl cl-part-groups">
          <caption className="e-visually-hidden">{p.byGroup}</caption>
          <thead>
            <tr>
              <th scope="col">{p.group}</th>
              <th scope="col">{p.answers}</th>
              <th scope="col" className="cl-part-result-h">
                {p.result}
                {rows.some((row) => row.state === 'left_out') ? (
                  <HelpTip label={p.resultLabel} text={interpolate(p.resultHelp, { min })} align="end" />
                ) : null}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" style={{ paddingLeft: `${10 + row.depth * 14}px` }}>
                  {groupName(row)}
                </th>
                <td>
                  <span className="cl-part-count">
                    <span className="e-num">
                      {interpolate(p.answered, { answered: row.answered, invited: row.invited })}
                    </span>
                    <span className="e-bar cl-part-mini" aria-hidden="true">
                      <i style={{ width: `${share(row.answered, row.invited)}%` }} />
                    </span>
                  </span>
                </td>
                <td className={`cl-part-state is-${row.state}`}>{stateLabel(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}

type Step = {
  key: string
  state: 'done' | 'next' | 'warn'
  text: string
  notes?: string[]
  day?: string
}

const stepIcon = { done: Check, next: Clock, warn: WarningCircle }

export function planSteps(survey: SurveyDetail, results: SurveyResults | null, today: string): Step[] {
  const t = text.plan
  const min = results?.minGroupSize ?? MIN_GROUP_SIZE
  const { invited, unreachable, answering } = survey.counts
  const plan = survey.plan
  const toInvite = plan?.toInvite ?? 0
  const startedOn = survey.openedAt ? [survey.opensOn, dayOf(survey.openedAt)].sort().at(-1) : survey.opensOn
  const hasOpenQuestions = survey.questions.some((question) => question.kind === 'open')
  const steps: Step[] = []
  const asked = invited - toInvite - unreachable
  if (asked > 0 || toInvite === 0)
    steps.push({ key: 'invited', state: 'done', text: plural(asked, t.invited), day: startedOn })
  if (toInvite > 0)
    steps.push({
      key: 'to-invite',
      state: 'next',
      text: plural(toInvite, t.toInvite),
      day: survey.opensOn > today ? survey.opensOn : undefined,
    })
  if (unreachable > 0)
    steps.push({
      key: 'unreachable',
      state: 'warn',
      text: plural(unreachable, t.unreachable),
      notes: [t.unreachableNote],
    })
  if (survey.status === 'open' && plan) {
    if (plan.reminded > 0)
      steps.push({ key: 'reminded', state: 'done', text: plural(plan.reminded, t.reminded) })
    for (const reminder of plan.reminders)
      steps.push({
        key: `remind-${reminder.on}`,
        state: 'next',
        text: plural(reminder.count, t.remind),
        notes: [t.remindNote],
        day: reminder.on,
      })
    steps.push({
      key: 'close',
      state: 'next',
      text: t.close,
      day: plan.closingDay,
      notes: [
        plural(answering, t.halfway),
        hasOpenQuestions ? interpolate(t.themes, { min }) : '',
        survey.createdBy ? interpolate(t.report, { name: survey.createdBy.name }) : t.reportCreator,
      ].filter(Boolean),
    })
  }
  if (survey.status === 'closed' && survey.closedAt) {
    const early = closedEarly(survey)
    steps.push({
      key: 'closed',
      state: 'done',
      text: early === null ? t.closedOnTime : plural(early, t.closedEarly),
      day: dayOf(survey.closedAt),
    })
    if (hasOpenQuestions && results) {
      const read = results.groups.some((group) => (group.themes?.items.length ?? 0) > 0)
      steps.push({
        key: 'themes',
        state: read ? 'done' : 'warn',
        text: read ? t.themesRead : interpolate(t.themesNone, { min }),
      })
    }
  }
  return steps
}

const dayLabel = (day: string, today: string) => (day === today ? text.plan.today : formatCalendarDate(day))

export function AgentPlan({
  survey,
  results,
  today = localToday(),
}: {
  survey: SurveyDetail
  results: SurveyResults | null
  today?: string
}) {
  const steps = planSteps(survey, results, today)
  return (
    <section className="e-card cl-plan" aria-labelledby="cl-plan-title">
      <h2 className="cl-group-h cl-plan-title" id="cl-plan-title">
        <AiMark />
        {survey.status === 'open' ? text.plan.open : text.plan.closed}
      </h2>
      <ol className="cl-plan-steps">
        {steps.map((step) => {
          const Icon = stepIcon[step.state]
          return (
            <li key={step.key} className={`is-${step.state}`}>
              <Icon className="cl-plan-icon" aria-hidden="true" />
              <span className="cl-plan-text">
                {step.text}
                {step.notes?.map((note) => (
                  <small key={note}>{note}</small>
                ))}
              </span>
              {step.day ? <span className="cl-plan-day e-num">{dayLabel(step.day, today)}</span> : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
