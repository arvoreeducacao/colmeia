import { LockKey } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, useUrlFilters } from '../../ui/list-link.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import type { CodingAction, CodingActivityEntry, CodingEnvironment } from './api/schemas.js'
import { formatDollars } from './coding.js'
import { CodingHeader, CodingNav } from './coding-nav.js'
import { Figure } from './coding-overview-page.js'
import { formatWhen } from './format.js'
import { liveRoomPath } from './live.js'
import { messages } from './messages.js'
import { prepPath } from './prep-kit.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.codingEnvironment
const log = text.log
const ALL = 'all'
const PAGE_SIZE = 25
const kinds = ['challenges', 'kit', 'interviews'] as const
type Kind = (typeof kinds)[number]
type Row = CodingActivityEntry & { who: string; when: string }

export const kindOf = (action: CodingAction): Kind =>
  action === 'kit_saved' ? 'kit' : action.startsWith('challenge_') ? 'challenges' : 'interviews'

const column = dataColumns<Row>()
const columns = column.columns([
  column.accessor('at', {
    id: 'when',
    header: log.columns.when,
    meta: { label: log.columns.when },
    cell: ({ row }) => <time dateTime={row.original.at}>{row.original.when}</time>,
  }),
  column.accessor('who', { id: 'who', header: log.columns.who, meta: { label: log.columns.who } }),
  column.accessor((row) => log.actions[row.action], {
    id: 'action',
    header: log.columns.action,
    meta: { label: log.columns.action },
  }),
  column.accessor((row) => row.target ?? '', {
    id: 'target',
    header: log.columns.target,
    meta: { label: log.columns.target },
    cell: ({ row }) =>
      row.original.sessionId ? (
        <ListLink to={liveRoomPath(row.original.sessionId)}>{row.original.target}</ListLink>
      ) : (
        (row.original.target ?? log.kit)
      ),
  }),
])

function ActivityLog({ rows }: { rows: readonly Row[] }) {
  const [filters, change] = useUrlFilters({ q: '', kind: ALL })
  const shown = rows.filter(
    (row) =>
      matches(`${row.who} ${row.target ?? ''}`, filters.q) &&
      (filters.kind === ALL || kindOf(row.action) === filters.kind),
  )
  if (rows.length === 0) return <ListEmpty title={log.empty} />
  return (
    <>
      <FilterBar
        label={log.label}
        count={plural(shown.length, log.count)}
        filtering={filters.kind !== ALL || filters.q !== ''}
        onClear={() => change({ q: '', kind: ALL })}
      >
        <SearchField label={log.search} value={filters.q} onChange={(q) => change({ q })} />
        <Select
          label={log.kind}
          hideLabel
          options={[
            { value: ALL, label: `${log.kind}: ${log.all}` },
            ...kinds.map((kind) => ({ value: kind as string, label: log.kinds[kind] })),
          ]}
          value={filters.kind}
          onChange={(kind) => change({ kind })}
        />
      </FilterBar>
      {shown.length === 0 ? (
        <ListEmpty title={log.none} onClear={() => change({ q: '', kind: ALL })} />
      ) : (
        <DataTable
          className="e-stack"
          columns={columns}
          rows={shown}
          rowId={(row) => row.id}
          pageSize={PAGE_SIZE}
        />
      )}
    </>
  )
}

export function CodingEnvironmentView({
  environment,
  entries,
  now,
}: {
  environment: CodingEnvironment
  entries: readonly CodingActivityEntry[]
  now: Date
}) {
  const { ready, open, ai } = environment
  const rows = useMemo(
    () =>
      entries.map((entry) => ({
        ...entry,
        who: entry.actorName ?? log.someone,
        when: formatWhen(entry.at, now),
      })),
    [entries, now],
  )
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={messages.codingBoard.nav.title}
        title={messages.codingBoard.nav.places.environment}
        summary={text.intro}
        actions={<ButtonLink to={prepPath}>{text.changeLimit}</ButtonLink>}
      />
      <CodingNav place="environment" />
      <dl className="rc-board-figures rc-environment">
        <Figure label={text.room} value={ready ? text.ready : text.off} note={plural(open, text.open)} />
        <Figure
          label={text.ai}
          help={text.aiHelp}
          value={ai.last ? (ai.last.ok ? text.aiOk : text.aiFailed) : text.aiNone}
          note={ai.last ? interpolate(text.aiLast, { when: formatWhen(ai.last.at, now) }) : ''}
        />
        <Figure
          label={text.spend}
          value={formatDollars(ai.spentUsd)}
          note={interpolate(text.limit, {
            percent: Math.round((ai.spentUsd / ai.limitUsd) * 100),
            limit: formatDollars(ai.limitUsd),
          })}
        />
      </dl>
      <section className="rc-board-section" aria-labelledby="coding-log">
        <h2 id="coding-log" className="rc-h">
          {log.title}
          <HelpTip label={log.title} text={log.help} />
        </h2>
        <ActivityLog rows={rows} />
      </section>
    </div>
  )
}

export function CodingEnvironmentPage() {
  const { client } = useRecruiting()
  const load = useCallback(async () => {
    const [environment, entries] = await Promise.all([
      client.getCodingEnvironment(),
      client.listCodingActivity(),
    ])
    return { environment, entries, now: new Date() }
  }, [client])
  const { state, reload } = useLoader(load)
  const title = messages.codingBoard.nav.places.environment
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  const forbidden = state.status === 'error' && state.error instanceof ApiError && state.error.status === 403
  return (
    <>
      <CodingHeader place="environment" />
      <h1 className="e-visually-hidden">{title}</h1>
      {state.status === 'loading' ? (
        <BoardLoading eyebrow={messages.codingBoard.nav.title} title={title} shape="table" tabs stats={2} />
      ) : state.status === 'ready' ? (
        <CodingEnvironmentView {...state.data} />
      ) : forbidden ? (
        <div className="e-body">
          <EmptyState
            icon={LockKey}
            title={messages.challenges.forbidden.title}
            text={messages.challenges.forbidden.text}
          />
        </div>
      ) : (
        <LoadError onRetry={reload} />
      )}
    </>
  )
}
