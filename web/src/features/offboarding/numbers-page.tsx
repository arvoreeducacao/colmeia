import { SignOut } from '@phosphor-icons/react'
import { type ReactNode, useCallback } from 'react'
import {
  type ExitCounts,
  type ExitNumbers,
  periodSchema,
  type ReasonGroup,
} from '../../../../src/offboarding/numbers-model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { useUrlFilters } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { Bar } from '../indicators/bar.js'
import { loadNumbers } from './api.js'
import { messages } from './messages.js'
import { Crumb } from './offboarding-page.js'

const t = messages.numbers

const number = (value: number) => value.toLocaleString('pt-BR')

export const rangeText = ({ from, to }: Pick<ExitNumbers, 'from' | 'to'>) =>
  interpolate(t.range, { from: formatCalendarDate(from, 'long'), to: formatCalendarDate(to, 'long') })

export function talksDetail({ recorded, leftOut, total }: ExitCounts['talks']): string {
  if (total === 0) return t.kpis.talksNone
  if (recorded === total) return t.kpis.talksAll
  const open = total - recorded - leftOut
  return [
    open > 0 ? plural(open, t.kpis.talksOpen) : null,
    leftOut > 0 ? plural(leftOut, t.kpis.talksLeftOut) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function Kpi({
  label,
  help,
  value,
  detail,
}: {
  label: string
  help?: string
  value: string
  detail: string
}) {
  return (
    <div>
      <b className="e-num">{value}</b>
      <span className="in-kpi-label">
        {label}
        {help ? <HelpTip label={label} text={help} side="below" /> : null}
      </span>
      <span className="in-kpi-detail">{detail}</span>
    </div>
  )
}

function Summary({ counts, period }: { counts: ExitCounts; period: string }) {
  const { exits, previous, decided, talks } = counts
  const share = (count: number) =>
    interpolate(t.kpis.share, { percent: Math.round((count / Math.max(1, exits)) * 100) })
  return (
    <section aria-label={t.kpis.label} className="e-kpis in-kpis of-kpis">
      <Kpi
        label={t.kpis.exits}
        value={number(exits)}
        detail={interpolate(t.kpis.previous, { count: number(previous), year: Number(period) - 1 })}
      />
      {decided ? (
        <>
          <Kpi label={t.kpis.person} value={number(decided.person)} detail={share(decided.person)} />
          <Kpi
            label={t.kpis.company}
            help={t.kpis.companyHelp}
            value={number(decided.company)}
            detail={[
              share(decided.company),
              decided.unknown > 0 ? interpolate(t.kpis.unknown, { count: number(decided.unknown) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </>
      ) : null}
      <Kpi
        label={t.kpis.talks}
        help={t.kpis.talksHelp}
        value={
          talks.total > 0
            ? interpolate(t.kpis.talksValue, { recorded: number(talks.recorded), total: number(talks.total) })
            : '–'
        }
        detail={talksDetail(talks)}
      />
    </section>
  )
}

type CountRow = { key: string; name: string; count: number; muted?: boolean; extra?: ReactNode }

function CountTable({
  titleId,
  rows,
  columns,
}: {
  titleId: string
  rows: readonly CountRow[]
  columns: { name: string; count: string; extra?: string }
}) {
  const max = Math.max(0, ...rows.map((row) => row.count))
  return (
    <table className="e-tbl in-tbl of-counts" aria-labelledby={titleId}>
      <thead className={columns.extra ? undefined : 'e-visually-hidden'}>
        <tr>
          <th scope="col">{columns.name}</th>
          <th scope="col">{columns.count}</th>
          {columns.extra ? (
            <th scope="col" className="in-num">
              {columns.extra}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={row.muted ? 'e-muted' : undefined}>
            <th scope="row">{row.name}</th>
            <td>
              <span className="in-size">
                <span className="e-num">{number(row.count)}</span>
                <Bar value={row.count} max={max} />
              </span>
            </td>
            {columns.extra ? <td className="in-num e-num e-muted">{row.extra}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const restRow = (name: string, count: number): CountRow[] =>
  count > 0 ? [{ key: 'rest', name, count, muted: true }] : []

function Areas({ data }: { data: ExitNumbers }) {
  const { minimum } = data
  const title = 'of-numbers-areas'
  return (
    <section className="of-numbers-block">
      <h3 className="in-h2" id={title}>
        {t.areas.title}
        <HelpTip label={t.areas.title} text={interpolate(t.areas.help, { minimum })} />
      </h3>
      {data.areas.length === 0 ? (
        <p className="of-numbers-note">{interpolate(t.areas.none, { minimum })}</p>
      ) : (
        <CountTable
          titleId={title}
          columns={{
            name: t.areas.area,
            count: t.areas.exits,
            extra: interpolate(t.areas.previous, { year: Number(data.period) - 1 }),
          }}
          rows={[
            ...data.areas.map((area) => ({
              key: area.id,
              name: area.name,
              count: area.exits,
              extra: area.previous === null ? t.areas.previousHidden : number(area.previous),
            })),
            ...restRow(t.areas.others, data.otherAreas),
          ]}
        />
      )}
    </section>
  )
}

export function reasonsNote({ cut }: ReasonGroup, total: number | null, minimum: number): string | null {
  if (!cut) return total === 0 ? t.reasons.none : interpolate(t.reasons.hidden, { minimum })
  return (
    [
      cut.rows.length === 0 && cut.rest > 0 ? interpolate(t.reasons.scattered, { minimum }) : null,
      cut.unnamed > 0 ? plural(cut.unnamed, t.reasons.unnamed) : null,
    ]
      .filter(Boolean)
      .join(' ') || null
  )
}

function Reasons({ group, total, minimum }: { group: ReasonGroup; total: number | null; minimum: number }) {
  const { of, cut } = group
  const title = `of-numbers-${of}`
  const note = reasonsNote(group, total, minimum)
  return (
    <section>
      <h4 className="in-h3" id={title}>
        {t.reasons[of]}
      </h4>
      {cut && cut.rows.length > 0 ? (
        <CountTable
          titleId={title}
          columns={{ name: t.reasons.reason, count: t.reasons.count }}
          rows={[
            ...cut.rows.map((row) => ({ key: row.name, name: row.name, count: row.count })),
            ...restRow(t.reasons.others, cut.rest),
          ]}
        />
      ) : null}
      {note ? <p className="of-numbers-note">{note}</p> : null}
    </section>
  )
}

export function ExitNumbersView({
  data,
  onPeriod,
}: {
  data: ExitNumbers
  onPeriod: (period: string) => void
}) {
  const { company: counts, minimum, period } = data
  return (
    <div className="of-numbers">
      <div className="of-numbers-filters">
        <Select
          label={t.period}
          value={period}
          options={data.years.map((year) => ({ value: year, label: year }))}
          onChange={onPeriod}
        />
      </div>
      {counts.exits === 0 ? (
        <EmptyState icon={SignOut} title={t.empty.title} text={t.empty.text} />
      ) : (
        <>
          <Summary counts={counts} period={period} />
          {counts.exits < minimum ? (
            <p className="of-numbers-note">{interpolate(t.few, { minimum })}</p>
          ) : (
            <>
              <Areas data={data} />
              <section className="of-numbers-block" aria-labelledby="of-numbers-reasons">
                <h3 className="in-h2" id="of-numbers-reasons">
                  {t.reasons.title}
                  <HelpTip label={t.reasons.title} text={interpolate(t.reasons.help, { minimum })} />
                </h3>
                <div className="of-numbers-sides">
                  {counts.reasons.map((group) => (
                    <Reasons
                      key={group.of}
                      group={group}
                      total={counts.decided?.[group.of] ?? null}
                      minimum={minimum}
                    />
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}

export function ExitNumbersPage() {
  const [filters, change] = useUrlFilters({ period: '' })
  const period = periodSchema.safeParse(filters.period).data ?? ''
  const load = useCallback((signal: AbortSignal) => loadNumbers(period, signal), [period])
  const resource = useResource(load)
  return (
    <>
      <Crumb name={t.crumb} />
      <div className="e-body">
        <ModelHead
          title={t.title}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? rangeText(resource.data) : undefined}
        />
        <ResourceView resource={resource} loading={t.loading} shape="table" stats={3} error={t.failure}>
          {(data) => <ExitNumbersView data={data} onPeriod={(next) => change({ period: next })} />}
        </ResourceView>
      </div>
    </>
  )
}
