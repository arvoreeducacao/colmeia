import { CaretRight, Check, LockSimple, UsersThree } from '@phosphor-icons/react'
import { Command } from 'cmdk'
import { Popover } from 'radix-ui'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import { SearchField } from '../../ui/search-field.js'
import { searchFilter } from '../../ui/select.js'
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

export const proposeHoldMs = 5000

type ProposeState =
  | { kind: 'idle' }
  | { kind: 'held'; openingId: string }
  | { kind: 'busy'; openingId: string }
  | { kind: 'done'; openingId: string }
  | { kind: 'duplicate' }
  | { kind: 'failed' }

function OpeningPicker({
  entry,
  openings,
  disabled,
  onPick,
}: {
  entry: TalentPoolEntry
  openings: TalentPool['openings']
  disabled: boolean
  onPick: (openingId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const label = interpolate(text.openingLabel, { name: entry.name })
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <Popover.Trigger asChild>
        <Button size="sm" disabled={disabled} aria-label={label}>
          {text.proposeFor}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="e-pop e-listbox-pop e-command-pop"
        >
          <Command filter={searchFilter} label={label} loop>
            <Command.Input
              className="e-command-input"
              placeholder={text.searchOpening}
              value={query}
              onValueChange={setQuery}
            />
            <Command.List className="e-listbox">
              <Command.Empty className="e-listbox-empty">{text.noOpeningFound}</Command.Empty>
              {openings.map((opening) => (
                <Command.Item
                  key={opening.id}
                  value={opening.id}
                  keywords={[opening.title]}
                  className="e-option"
                  onSelect={() => {
                    setOpen(false)
                    onPick(opening.id)
                  }}
                >
                  <span className="e-option-label">{opening.title}</span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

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
  const [state, setState] = useState<ProposeState>({ kind: 'idle' })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      pending.current?.()
    },
    [],
  )

  const titleOf = (openingId: string) => openings.find((opening) => opening.id === openingId)?.title ?? ''

  const pick = (openingId: string) => {
    const run = () => {
      pending.current = null
      timer.current = null
      setState({ kind: 'busy', openingId })
      onPropose(entry, openingId).then(
        () => setState({ kind: 'done', openingId }),
        (error) =>
          setState({ kind: error instanceof ApiError && error.status === 409 ? 'duplicate' : 'failed' }),
      )
    }
    pending.current = run
    timer.current = setTimeout(run, proposeHoldMs)
    setState({ kind: 'held', openingId })
  }

  if (state.kind === 'held' || state.kind === 'busy') {
    return (
      <span className="rc-tp-done" role="status">
        {interpolate(text.proposedTo, { title: titleOf(state.openingId) })}
        {state.kind === 'held' ? (
          <>
            <span aria-hidden="true"> · </span>
            <button
              type="button"
              className="rc-undo"
              onClick={() => {
                if (timer.current) clearTimeout(timer.current)
                timer.current = null
                pending.current = null
                setState({ kind: 'idle' })
              }}
            >
              {text.undo}
            </button>
          </>
        ) : null}
      </span>
    )
  }
  if (state.kind === 'done') {
    return (
      <span className="rc-tp-done" role="status">
        <Check className="rc-int-ok" aria-hidden="true" />
        <Link to={`/openings/${state.openingId}`}>
          {interpolate(text.proposedTo, { title: titleOf(state.openingId) })}
        </Link>
        <HelpTip label={text.proposedLabel} text={text.proposedHelp} />
      </span>
    )
  }
  if (openings.length === 0) return <span className="e-muted">{text.noOpenings}</span>
  return (
    <div className="rc-tp-propose">
      <OpeningPicker entry={entry} openings={openings} disabled={disabled} onPick={pick} />
      {state.kind === 'duplicate' || state.kind === 'failed' ? (
        <p className="rc-tp-error" role="alert">
          {state.kind === 'duplicate' ? text.duplicate : text.failed}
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
            <b className="rc-tp-name">{row.original.name}</b>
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

function Header({ help }: { help?: string }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{text.title}</span>
        {help ? <HelpTip label={text.title} text={help} side="below" /> : null}
      </nav>
      <ExampleDataTag help={false} />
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
      <Header help={interpolate(text.help, { months: pool.windowMonths, score: pool.minScore })} />
      {pool.entries.length === 0 ? (
        <div className="e-body">
          <ModelHead eyebrow={text.eyebrow} title={text.title} summary={text.sub} />
          <EmptyState icon={UsersThree} title={text.empty.title} text={text.empty.text} />
        </div>
      ) : (
        <div className="e-body rc-tp-page">
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            summary={`${plural(pool.entries.length, text.summary)}. ${text.sub}`}
          />
          <section className="rc-rj-list" aria-label={text.title}>
            <fieldset className="e-toolbar">
              <legend className="e-visually-hidden">{text.search}</legend>
              <SearchField label={text.search} value={query} onChange={setQuery} />
              <span className="e-toolbar-count e-num" role="status">
                {plural(rows.length, text.count)}
              </span>
            </fieldset>
            {rows.length === 0 ? (
              <ListEmpty title={text.emptyFilter} clears="search" onClear={() => setQuery('')} />
            ) : (
              <DataTable
                className="rc-tp-tbl e-stack"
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
          <ModelHead eyebrow={text.eyebrow} title={text.title} pending />
          <Skeleton shape="table" filters avatar columns={5} label={messages.loading} rows={4} />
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
