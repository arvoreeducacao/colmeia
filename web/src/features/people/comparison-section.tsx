import { type ReactNode, useCallback } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { HelpTip } from '../../ui/help-tip.js'
import { performanceMessages } from '../reviews/performance-messages.js'
import { type Comparison, loadComparison } from './comparison-api.js'
import { comparisonMessages as text } from './comparison-messages.js'
import { Part } from './leader-view.js'

type Column = {
  key: 'hiring' | 'probation' | 'performance'
  when: string | null
  result: string[]
  strengths: string[]
  toWatch: string[]
  link: { to: string; label: string } | null
}

const day = (value: string | null) => (value ? formatCalendarDate(value.slice(0, 10), 'long') : null)
const written = (value: string) => (value.trim() ? [value.trim()] : [])

function hiringColumn(hiring: Comparison['hiring']): Column {
  const interviews = hiring?.interviews ?? []
  const scores = [
    ...(hiring?.screening ? [{ stage: text.screening, score: hiring.screening.score }] : []),
    ...(hiring?.trials ?? []).flatMap((trial) =>
      trial.score === null ? [] : [{ stage: trial.stage || text.trial[trial.kind], score: trial.score }],
    ),
  ]
  return {
    key: 'hiring',
    when: day(interviews.at(-1)?.at ?? hiring?.trials.at(-1)?.at ?? null),
    result: [
      ...interviews
        .filter(({ total }) => total > 0)
        .map(({ stage, met, total }) => interpolate(text.met, { stage, met, total })),
      ...scores.map(({ stage, score }) =>
        interpolate(text.score, { stage, score: score.toLocaleString('pt-BR') }),
      ),
      ...(hiring && hiring.interviews === null ? [text.openingOnly] : []),
    ],
    strengths: interviews.flatMap((interview) => interview.strengths),
    toWatch: interviews.flatMap((interview) => interview.toWatch),
    link: hiring?.openingId
      ? {
          to: `/openings/${hiring.openingId}/applications/${hiring.applicationId}`,
          label: text.open.hiring,
        }
      : null,
  }
}

function probationColumn(probation: Comparison['probation']): Column {
  const reading = probation?.reading ?? null
  const rows = (ok: boolean) =>
    (reading?.rows ?? [])
      .filter((row) => (row.signal === 'ok') === ok)
      .map((row) => `${row.topic}: ${row.today}`)
  const pending = probation?.status === 'open' ? text.started : text.noReading
  return {
    key: 'probation',
    when: day(probation?.readAt ?? null),
    result: probation
      ? [
          reading && probation.day !== null ? interpolate(text.day, { day: probation.day }) : pending,
          ...(reading ? [reading.risk ? text.risk : text.noRisk] : []),
          ...(probation.decision ? [text.decision[probation.decision]] : []),
        ]
      : [],
    strengths: rows(true),
    toWatch: rows(false),
    link: null,
  }
}

function performanceColumn(review: Comparison['performance'], leads: boolean): Column {
  const level = performanceMessages.level
  return {
    key: 'performance',
    when: day(review?.signedAt ?? null),
    result: review
      ? [
          review.cycle,
          ...(review.performance
            ? [interpolate(text.performance, { level: level[review.performance] })]
            : []),
          ...(review.culture ? [interpolate(text.culture, { level: level[review.culture] })] : []),
        ]
      : [],
    strengths: written(review?.strongest ?? ''),
    toWatch: written(review?.toDevelop ?? ''),
    link: review
      ? {
          to: `${leads ? '/me/team/reviews' : '/reviews/cycles'}/${review.cycleId}`,
          label: text.open.performance,
        }
      : null,
  }
}

function Lines({ items }: { items: string[] }): ReactNode {
  if (items.length === 0) return <span className="e-muted">{text.none}</span>
  return (
    <ul className="pp-compare-lines">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

export function ComparisonTable({ data, leads }: { data: Comparison; leads: boolean }) {
  if (!data.hiring && !data.probation && !data.performance) return <p className="pp-note">{text.empty}</p>
  const columns = [
    hiringColumn(data.hiring),
    probationColumn(data.probation),
    performanceColumn(data.performance, leads),
  ]
  return (
    <table className="pp-compare">
      <caption className="e-visually-hidden">{text.title}</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="e-visually-hidden">{text.row}</span>
          </th>
          {columns.map((column) => (
            <th key={column.key} scope="col">
              {text.columns[column.key]}
              {column.when ? <span className="pp-compare-when">{column.when}</span> : null}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {(['result', 'strengths', 'toWatch'] as const).map((row) => (
          <tr key={row}>
            <th scope="row">{text.rows[row]}</th>
            {columns.map((column) => (
              <td key={column.key} data-label={text.columns[column.key]}>
                <Lines items={column[row]} />
                {row === 'result' && column.link ? (
                  <Link className="pp-compare-link" to={column.link.to}>
                    {column.link.label}
                  </Link>
                ) : null}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ComparisonSection({
  personId,
  session,
  leads,
}: {
  personId: string
  session: Session
  leads: boolean
}) {
  const load = useCallback(
    (signal: AbortSignal) => loadComparison(personId, session)(signal),
    [personId, session],
  )
  const resource = useResource(load)
  return (
    <Part
      id="comparison"
      copy={text}
      help={<HelpTip label={text.helpLabel} text={text.help} />}
      resource={resource}
      shape="list"
      rows={3}
    >
      {(data) => <ComparisonTable data={data} leads={leads} />}
    </Part>
  )
}
