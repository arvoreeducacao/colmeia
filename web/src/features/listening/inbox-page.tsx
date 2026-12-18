import { Ear, LockKey, MagnifyingGlass } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { type Resource, useResource } from '../../api/use-resource.js'
import { formatCalendarDate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadReports, type ReportSummary } from './api.js'
import { CasesSection } from './cases.js'
import { RecipientConduct } from './conduct-alerts.js'
import type { Recovery } from './e2e-api.js'
import { listeningMessages } from './messages.js'
import { useVaultData } from './use-vault.js'
import { useVaultSession } from './vault-session.js'
import { UnlockedBar, VaultGate } from './vault-ui.js'
import {
  countByFilter,
  daysSince,
  filterReports,
  type ListFilter,
  needsAnswer,
  relativeDay,
  situationDot,
  situationOf,
  sortReports,
  waitingSince,
} from './view.js'

const text = listeningMessages.inbox
const vault = listeningMessages.vault

function SituationCell({ report, now }: { report: ReportSummary; now: Date }) {
  const situation = situationOf(report)
  return (
    <span className="ls-situation">
      <StatusDot status={situationDot[situation]} />
      <span>
        <b>{text.situation[situation]}</b>
        {needsAnswer(report) ? (
          <small>{plural(daysSince(waitingSince(report), now), text.waitingFor)}</small>
        ) : null}
      </span>
    </span>
  )
}

function LastMessageCell({ report, now }: { report: ReportSummary; now: Date }) {
  if (!report.lastMessageAt || !report.lastMessageFrom)
    return <span className="e-muted">{text.noMessages}</span>
  return (
    <span className="ls-last">
      <span>
        {relativeDay(report.lastMessageAt, now)} · {text.lastFrom[report.lastMessageFrom]}
      </span>
      <small>{plural(report.messages, text.messageCount)}</small>
    </span>
  )
}

export function ReportsTable({
  reports,
  filter,
  query,
  now = new Date(),
  locked = false,
}: {
  reports: readonly ReportSummary[]
  filter: ListFilter
  query: string
  now?: Date
  locked?: boolean
}) {
  const rows = sortReports(filterReports(reports, filter, query))
  if (rows.length === 0) {
    const empty = query.trim() ? text.empty.search : text.empty[filter]
    return <EmptyState look="card" icon={Ear} title={empty.title} text={empty.text} />
  }
  return (
    <div className="ls-table-wrap">
      <table className={locked ? 'e-tbl ls-table ls-table-locked' : 'e-tbl ls-table'}>
        <caption className="e-visually-hidden">{text.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{text.columns.protocol}</th>
            <th scope="col">{text.columns.situation}</th>
            {locked ? null : <th scope="col">{text.columns.reporter}</th>}
            <th scope="col">{text.columns.channel}</th>
            <th scope="col">{text.columns.received}</th>
            {locked ? null : <th scope="col">{text.columns.last}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((report) => (
            <tr key={report.id}>
              <td>
                <Link className="ls-row-link" to={`/listening/reports/${encodeURIComponent(report.id)}`}>
                  {report.protocol}
                </Link>
              </td>
              <td>
                <SituationCell report={report} now={now} />
              </td>
              {locked ? null : (
                <td>{report.identified ? text.reporter.identified : text.reporter.anonymous}</td>
              )}
              <td>{text.channel[report.channel]}</td>
              <td className="e-num">
                <span className="ls-cell-label">{text.receivedLabel} </span>
                {formatCalendarDate(report.receivedOn)}
              </td>
              {locked ? null : (
                <td>
                  <LastMessageCell report={report} now={now} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const forbidden = (resource: Resource<unknown>) =>
  resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 403

export function HolderNotice({ recovery }: { recovery: Recovery | null }) {
  if (!recovery?.isHolder) return null
  const waiting = recovery.requests.length
  if (waiting === 0 && recovery.key) return null
  return (
    <section className="e-card vt-holder" aria-label={vault.holderNotice.open}>
      <p>{waiting > 0 ? plural(waiting, vault.holderNotice.requests) : vault.holderNotice.noCode}</p>
      <ButtonLink
        variant={waiting > 0 ? 'primary' : 'default'}
        size="sm"
        to={waiting > 0 ? '/listening/recovery' : '/listening/recovery/setup'}
      >
        {waiting > 0 ? vault.holderNotice.open : vault.holderNotice.generate}
      </ButtonLink>
    </section>
  )
}

function VaultSection() {
  const { resource, reload } = useVaultData()
  const session = useVaultSession()
  const { person } = useSession()
  if (session)
    return (
      <>
        <UnlockedBar session={session} />
        {resource.status === 'ready' ? <HolderNotice recovery={resource.data.recovery} /> : null}
      </>
    )
  return (
    <ResourceView resource={resource} loading={vault.loading} shape="form" rows={2} error={vault.failure}>
      {(data) => (
        <>
          <HolderNotice recovery={data.recovery} />
          {data.status ? (
            <VaultGate
              status={data.status}
              holder={data.recovery?.holder ?? null}
              person={{ id: person.id, name: person.name }}
              onChanged={reload}
            />
          ) : null}
        </>
      )}
    </ResourceView>
  )
}

function VaultHolderOnly() {
  const { resource } = useVaultData()
  if (resource.status !== 'ready') return null
  return <HolderNotice recovery={resource.data.recovery} />
}

export function InboxPage() {
  const session = useVaultSession()
  const resource = useResource(loadReports)
  const [filter, setFilter] = useState<ListFilter>('open')
  const [query, setQuery] = useState('')
  const reports = resource.status === 'ready' ? resource.data : null
  const counts = useMemo(() => (reports ? countByFilter(reports) : null), [reports])
  const waiting = reports ? reports.filter(needsAnswer).length : null
  return (
    <>
      <PageHeader
        title={text.title}
        meta={
          waiting === null ? undefined : (
            <span className="ls-meta">
              {plural(waiting, text.waiting)}
              <HelpTip label={text.title} text={text.help} side="below" />
            </span>
          )
        }
        actions={
          forbidden(resource) ? undefined : (
            <label className="ls-search">
              <MagnifyingGlass aria-hidden="true" />
              <span className="e-visually-hidden">{text.search}</span>
              <input
                type="search"
                placeholder={text.search}
                value={query}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )
        }
      />
      <div className="e-body ls-body">
        {forbidden(resource) ? (
          <>
            <VaultHolderOnly />
            <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
          </>
        ) : (
          <>
            <VaultSection />
            <RecipientConduct />
            <FilterTabs
              label={text.filter.label}
              tabs={[
                { id: 'open', label: text.filter.open, count: counts?.open },
                { id: 'closed', label: text.filter.closed, count: counts?.closed },
                { id: 'all', label: text.filter.all, count: counts?.all },
              ]}
              value={filter}
              onChange={setFilter}
              countsLoading={resource.status === 'loading'}
            />
            <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
              {(data) => <ReportsTable reports={data} filter={filter} query={query} locked={!session} />}
            </ResourceView>
            <CasesSection unlocked={session !== null} />
          </>
        )}
      </div>
    </>
  )
}
