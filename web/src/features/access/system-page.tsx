import { CaretRight, PlugsConnected } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { useListSearch } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import type { AccessBoard } from './api.js'
import { systemsPath } from './decision.js'
import { messages } from './messages.js'
import { ReadNote } from './systems-page.js'
import {
  type AccountsTab,
  filterAccounts,
  hasProblem,
  type KindFilter,
  kindCounts,
  type SystemRow,
  systemAccounts,
  systemRows,
} from './systems-view.js'
import { type ReadState, useBoardReading } from './use-board-reading.js'

const t = messages.systemsPage

const pageSize = 50

export function SystemAccounts({ board, row }: { board: AccessBoard; row: SystemRow }) {
  const d = t.accounts
  const accounts = useMemo(() => systemAccounts(board, row.id), [board, row.id])
  const [tab, setTab] = useState<AccountsTab>(row.withoutPerson > 0 ? 'stray' : 'all')
  const [kind, setKind] = useState<KindFilter>('any')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const kinds = kindCounts(accounts)
  const shown = filterAccounts(accounts, tab, kind, query)
  const strays = accounts.filter((account) => account.stray).length
  return (
    <div className="ac-sys-detail">
      <FilterTabs
        label={d.tabs}
        tabs={[
          { id: 'all', label: d.all, count: accounts.length },
          { id: 'person', label: d.person, count: accounts.length - strays },
          { id: 'stray', label: d.stray, count: strays },
        ]}
        value={tab}
        onChange={(next) => {
          setTab(next)
          setLimit(pageSize)
        }}
      />
      {tab === 'stray' && strays > 0 ? (
        <FilterTabs
          label={d.kinds}
          tabs={[
            { id: 'any' as const, label: d.anyKind, count: strays },
            ...(['company', 'outside', 'service'] as const).map((id) => ({
              id,
              label: d.kind[id],
              count: kinds[id],
            })),
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next)
            setLimit(pageSize)
          }}
        />
      ) : null}
      <SearchField label={d.search} value={query} onChange={setQuery} />
      {shown.length === 0 ? (
        <ListEmpty title={d.none} clears="search" onClear={query.trim() ? () => setQuery('') : undefined} />
      ) : (
        <ul className="ac-sys-accounts">
          {shown.slice(0, limit).map((account) => (
            <li key={account.key} className="ac-sys-account">
              <span className="ac-sys-account-title">{account.title}</span>
              {account.detail ? <span className="ac-sys-account-detail">{account.detail}</span> : null}
              {account.kind ? <span className="ac-sys-account-kind">{d.kind[account.kind]}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit ? (
        <p className="ac-hero-more">
          <span className="e-muted">
            {interpolate(d.count, { shown: String(limit), total: String(shown.length) })}
          </span>
          <Button variant="tertiary" size="sm" onClick={() => setLimit(limit + pageSize)}>
            {d.more}
          </Button>
        </p>
      ) : null}
    </div>
  )
}

function ProblemDetail({ row, busy, onRead }: { row: SystemRow; busy: boolean; onRead: () => void }) {
  return (
    <div className="ac-sys-detail">
      <p className="ac-sys-problem-title">{t.accounts.problemTitle}</p>
      {row.reason ? <p className="e-muted">{row.reason}</p> : null}
      <div>
        <Button disabled={busy} onClick={onRead}>
          {busy ? t.reading : t.accounts.retry}
        </Button>
      </div>
    </div>
  )
}

function accountsLine(row: SystemRow) {
  return `${row.accounts} ${t.columns.accounts.toLowerCase()} · ${row.withPerson} ${t.columns.withPerson.toLowerCase()} · ${row.withoutPerson} ${t.columns.withoutPerson.toLowerCase()}`
}

export function SystemView({
  board,
  systemId,
  backTo,
  readState,
  onRead,
}: {
  board: AccessBoard
  systemId: string
  backTo: string
  readState: ReadState
  onRead: () => void
}) {
  const row = useMemo(() => systemRows(board).find((item) => item.id === systemId), [board, systemId])
  if (!row)
    return (
      <EmptyState
        icon={PlugsConnected}
        title={t.missing.title}
        text={t.missing.text}
        action={<ButtonLink to={backTo}>{t.missing.action}</ButtonLink>}
      />
    )
  const problem = hasProblem(row)
  return (
    <>
      <ModelHead
        eyebrow={messages.eyebrow}
        title={row.name}
        summary={problem ? undefined : accountsLine(row)}
      />
      <ReadNote state={readState} />
      {problem ? (
        <ProblemDetail row={row} busy={readState === 'busy'} onRead={onRead} />
      ) : (
        <SystemAccounts key={row.id} board={board} row={row} />
      )}
    </>
  )
}

export function SystemPage() {
  const { systemId = '' } = useParams()
  const backTo = `${systemsPath}${useListSearch()}`
  const { resource, readState, read } = useBoardReading()
  const name =
    resource.status === 'ready' ? resource.data.reading.find((item) => item.id === systemId)?.name : undefined
  useEffect(() => {
    document.title = pageTitle(name ?? t.title)
  }, [name])
  return (
    <>
      <header className="e-top">
        <nav aria-label={t.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to={backTo}>
            {t.title}
          </Link>
          {name ? (
            <>
              <CaretRight aria-hidden="true" />
              <span aria-current="page">{name}</span>
            </>
          ) : null}
        </nav>
      </header>
      <div className="e-body ac">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          heading
          tabs
          filters
          error={messages.failure}
        >
          {(board) => (
            <SystemView
              board={board}
              systemId={systemId}
              backTo={backTo}
              readState={readState}
              onRead={read}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
