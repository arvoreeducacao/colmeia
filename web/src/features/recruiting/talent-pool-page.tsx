import { CaretRight, Check, LockSimple, UsersThree } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useMaybeSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import type { TalentPool, TalentPoolEntry } from './api/schemas.js'
import { formatRelativeTime, formatScore } from './format.js'
import { messages } from './messages.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { canReviewRejections } from './rejections-page.js'
import { useLoader } from './use-loader.js'

const text = messages.talentPool

export const talentPoolPath = '/openings/talent-pool'

export function TalentPoolLink() {
  const session = useMaybeSession()
  if (!session || !canReviewRejections(session.roles)) return null
  return (
    <ButtonLink to={talentPoolPath} size="sm">
      <UsersThree aria-hidden="true" />
      {text.action}
    </ButtonLink>
  )
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function filterPool(entries: readonly TalentPoolEntry[], query: string): TalentPoolEntry[] {
  const needle = fold(query.trim())
  if (!needle) return [...entries]
  return entries.filter((entry) =>
    fold(
      [entry.name, entry.city ?? '', entry.openingTitle, entry.stageName, entry.summary ?? ''].join(' '),
    ).includes(needle),
  )
}

export function keptLine(entry: TalentPoolEntry): string {
  return entry.kept === 'late_stage'
    ? interpolate(text.lateStage, { stage: entry.stageName })
    : interpolate(text.highScore, { score: formatScore(entry.score ?? 0) })
}

type ProposeState = 'idle' | 'busy' | 'done' | 'duplicate' | 'failed'

function ProposeCell({
  entry,
  openings,
  disabled,
  onPropose,
}: {
  entry: TalentPoolEntry
  openings: TalentPool['openings']
  disabled: boolean
  onPropose: (entry: TalentPoolEntry, openingId: string) => Promise<void>
}) {
  const [openingId, setOpeningId] = useState(openings.length === 1 ? (openings[0]?.id ?? '') : '')
  const [state, setState] = useState<ProposeState>('idle')
  if (state === 'done') {
    const title = openings.find((opening) => opening.id === openingId)?.title ?? ''
    return (
      <span className="rc-tp-done" role="status">
        <Check className="rc-int-ok" aria-hidden="true" />
        <Link to={`/openings/${openingId}`}>{interpolate(text.proposed, { title })}</Link>
        <HelpTip label={text.proposedLabel} text={text.proposedHelp} />
      </span>
    )
  }
  if (openings.length === 0) return <span className="e-muted">{text.noOpenings}</span>
  return (
    <div className="rc-tp-propose">
      <Select
        label={interpolate(text.openingLabel, { name: entry.name })}
        hideLabel
        size="sm"
        className="rc-tp-select"
        value={openingId}
        options={[
          { value: '', label: text.chooseOpening },
          ...openings.map((o) => ({ value: o.id, label: o.title })),
        ]}
        onChange={(value) => {
          setOpeningId(value)
          setState('idle')
        }}
      />
      <Button
        size="sm"
        disabled={disabled || openingId === '' || state === 'busy'}
        onClick={() => {
          setState('busy')
          onPropose(entry, openingId).then(
            () => setState('done'),
            (error) => setState(error instanceof ApiError && error.status === 409 ? 'duplicate' : 'failed'),
          )
        }}
      >
        {text.propose}
      </Button>
      {state === 'duplicate' || state === 'failed' ? (
        <p className="rc-tp-error" role="alert">
          {state === 'duplicate' ? text.duplicate : text.failed}
        </p>
      ) : null}
    </div>
  )
}

function poolColumns(
  pool: TalentPool,
  now: Date,
  onPropose: (entry: TalentPoolEntry, openingId: string) => Promise<void>,
) {
  const column = dataColumns<TalentPoolEntry>()
  const c = text.columns
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'who',
      header: c.who,
      sortFn: byText,
      meta: { label: c.who },
      cell: ({ row }) => (
        <div className="rc-tp-who">
          <Avatar name={row.original.name} size="sm" />
          <div>
            <b>{row.original.name}</b>
            {row.original.city ? <p className="e-muted">{row.original.city}</p> : null}
          </div>
        </div>
      ),
    }),
    column.accessor((row) => row.openingTitle, {
      id: 'opening',
      header: c.opening,
      sortFn: byText,
      meta: { label: c.opening },
      cell: ({ row }) => (
        <div className="rc-tp-opening">
          <span>{row.original.openingTitle}</span>
          {row.original.summary ? (
            <p className="rc-tp-summary">
              <AiMark />
              {row.original.summary}
            </p>
          ) : null}
        </div>
      ),
    }),
    column.accessor((row) => keptLine(row), {
      id: 'kept',
      header: c.kept,
      sortFn: byText,
      meta: { label: c.kept },
      cell: ({ row }) => (
        <span className="rc-tp-kept">
          <span className="e-chip e-chip-line">{keptLine(row.original)}</span>
          {row.original.kept === 'high_score' ? <HelpTip label={c.kept} text={text.scoreHelp} /> : null}
        </span>
      ),
    }),
    column.accessor((row) => row.at, {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) => <time dateTime={row.original.at}>{formatRelativeTime(row.original.at, now)}</time>,
    }),
    column.display({
      id: 'action',
      header: c.action,
      meta: { label: c.action },
      cell: ({ row }) => (
        <ProposeCell
          entry={row.original}
          openings={pool.openings}
          disabled={!pool.canPropose}
          onPropose={onPropose}
        />
      ),
    }),
  ])
}

function Header() {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{text.title}</span>
      </nav>
      <ExampleDataTag />
    </header>
  )
}

export function TalentPoolView({
  pool,
  now,
  initialQuery = '',
  onPropose,
}: {
  pool: TalentPool
  now: Date
  initialQuery?: string
  onPropose: (entry: TalentPoolEntry, openingId: string) => Promise<void>
}) {
  const [query, setQuery] = useState(initialQuery)
  const columns = useMemo(() => poolColumns(pool, now, onPropose), [pool, now, onPropose])
  const rows = useMemo(() => filterPool(pool.entries, query), [pool.entries, query])
  return (
    <>
      <Header />
      <h1 className="e-visually-hidden">{text.title}</h1>
      {pool.entries.length === 0 ? (
        <div className="e-body">
          <EmptyState icon={UsersThree} title={text.empty.title} text={text.empty.text} />
        </div>
      ) : (
        <div className="e-body rc-tp-page">
          <p className="rc-setup-sub">
            {interpolate(text.sub, { months: pool.windowMonths, score: pool.minScore })}
          </p>
          <section className="rc-rj-list" aria-label={text.title}>
            <fieldset className="e-toolbar">
              <legend className="e-visually-hidden">{text.search}</legend>
              <SearchField label={text.search} value={query} onChange={setQuery} />
              <span className="e-toolbar-count e-num" role="status">
                {plural(rows.length, text.count)}
              </span>
            </fieldset>
            {rows.length === 0 ? (
              <p className="e-muted rc-rj-empty">{text.emptyFilter}</p>
            ) : (
              <DataTable
                className="rc-tp-tbl"
                columns={columns}
                rows={rows}
                rowId={(row) => row.applicationId}
                initialSorting={[{ id: 'when', desc: true }]}
                pageSize={50}
              />
            )}
          </section>
        </div>
      )}
    </>
  )
}

export function TalentPoolPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getTalentPool(), [client])
  const { state, reload } = useLoader(load)
  const onPropose = useCallback(
    (entry: TalentPoolEntry, openingId: string) => client.proposeFromPool(entry.applicationId, openingId),
    [client],
  )

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  if (state.status === 'loading')
    return (
      <>
        <Header />
        <div className="e-body">
          <Skeleton shape="table" label={messages.loading} rows={4} />
        </div>
      </>
    )
  if (state.status === 'error') {
    const forbidden = state.error instanceof ApiError && state.error.status === 403
    return (
      <>
        <Header />
        {forbidden ? (
          <div className="e-body">
            <EmptyState icon={LockSimple} title={text.forbidden.title} text={text.forbidden.text} />
          </div>
        ) : (
          <LoadError onRetry={reload} />
        )}
      </>
    )
  }
  return <TalentPoolView pool={state.data} now={new Date()} onPropose={onPropose} />
}
