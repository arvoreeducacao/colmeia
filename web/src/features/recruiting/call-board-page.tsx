import { LockKey, Phone } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ListLink, useUrlFilters } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { CallBoardRow, TeamAverages } from './api/schemas.js'
import {
  callColumnTitles,
  callRowPath,
  callStateDots,
  callStateLabel,
  canRenewLink,
  openingsOf,
  rowsOfOpening,
} from './call-board.js'
import { type CallLinkClient, CallLinkDialog } from './call-link.js'
import { CallHeader, CallNav } from './call-nav.js'
import { Figure } from './coding-overview-page.js'
import { formatDay, formatScore } from './format.js'
import { messages } from './messages.js'
import { CardListBones, LoadError, useRecruiting } from './recruiting-context.js'
import { averageOf, signedGap, TeamAveragesLine } from './team-averages.js'
import { useLoader } from './use-loader.js'

const text = messages.callBoard
const PAGE_SIZE = 25
const column = dataColumns<CallBoardRow>()

function Score({ value, strong = false }: { value: number | null | undefined; strong?: boolean }) {
  if (value === null || value === undefined)
    return (
      <span className="e-muted">
        <span aria-hidden="true">—</span>
        <span className="e-visually-hidden">{text.missing}</span>
      </span>
    )
  return strong ? <b>{formatScore(value)}</b> : formatScore(value)
}

function CallScore({
  call,
  averages,
}: {
  call?: CallBoardRow['calls'][number]
  averages: TeamAverages | null
}) {
  const score = call?.score ?? null
  const team = call ? averageOf(averages, call.title) : null
  if (score === null || !team) return <Score value={score} />
  const gap = signedGap(score, team.overall.average)
  return (
    <span className="rc-team-gap">
      <Score value={score} />
      <small>
        <span aria-hidden="true">{gap}</span>
        <span className="e-visually-hidden">{interpolate(messages.teamAverages.gap, { gap })}</span>
      </small>
    </span>
  )
}

function columnsFor(
  rows: readonly CallBoardRow[],
  averages: TeamAverages | null,
  onLink: (row: CallBoardRow) => void,
) {
  const scoreColumn = (
    id: string,
    header: string,
    read: (row: CallBoardRow) => number | null | undefined,
    help?: string,
    show?: (row: CallBoardRow) => ReactNode,
  ) =>
    column.accessor((row) => read(row) ?? undefined, {
      id,
      header,
      sortFn: byNumber,
      sortUndefined: 'last',
      meta: { label: header, numeric: true, ...(help ? { help: { label: header, text: help } } : {}) },
      cell: ({ row }) =>
        show ? show(row.original) : <Score value={read(row.original)} strong={id === 'score'} />,
    })
  return column.columns([
    column.accessor('candidateName', {
      id: 'candidate',
      header: text.columns.candidate,
      sortFn: byText,
      meta: { label: text.columns.candidate },
      cell: ({ row }) => (
        <span className="rc-board-who">
          <ListLink to={callRowPath(row.original)}>{row.original.candidateName}</ListLink>
          <small>{row.original.source}</small>
        </span>
      ),
    }),
    column.accessor(callStateLabel, {
      id: 'state',
      header: text.columns.state,
      sortFn: byText,
      meta: { label: text.columns.state },
      cell: ({ row }) => (
        <span className="rc-check-status">
          <StatusDot status={callStateDots[row.original.state]} />
          {callStateLabel(row.original)}
        </span>
      ),
    }),
    ...callColumnTitles(rows).map((title, index) =>
      scoreColumn(
        `call-${index}`,
        title,
        (row) => row.calls[index]?.score,
        undefined,
        (row) => <CallScore call={row.calls[index]} averages={averages} />,
      ),
    ),
    ...(rows.some((row) => row.exercise)
      ? [scoreColumn('exercise', text.columns.exercise, (row) => row.exercise?.score)]
      : []),
    scoreColumn('score', text.columns.score, (row) => row.score, text.scoreHelp),
    column.accessor((row) => text.decisions[row.decision], {
      id: 'decision',
      header: text.columns.decision,
      sortFn: byText,
      meta: { label: text.columns.decision },
      cell: ({ row }) =>
        row.original.decision === 'open' && row.original.state !== 'done' ? (
          <span className="e-muted" aria-hidden="true">
            —
          </span>
        ) : (
          text.decisions[row.original.decision]
        ),
    }),
    ...(rows.some(canRenewLink)
      ? [
          column.display({
            id: 'link',
            header: text.link.column,
            meta: { label: text.link.column },
            cell: ({ row }) =>
              canRenewLink(row.original) ? (
                <Button
                  size="sm"
                  aria-label={interpolate(text.link.openFor, { name: row.original.candidateName })}
                  onClick={() => onLink(row.original)}
                >
                  {text.link.open}
                </Button>
              ) : null,
          }),
        ]
      : []),
  ])
}

function Figures({ rows }: { rows: readonly CallBoardRow[] }) {
  const { figures } = text
  const done = rows.filter((row) => row.state === 'done')
  const waiting = rows.filter((row) => row.state === 'invited' || row.state === 'in_progress')
  const expired = rows.filter((row) => row.state === 'expired')
  const mark = rows[0]?.minScore ?? null
  const first = rows.map((row) => row.invitedAt).sort()[0] ?? ''
  return (
    <dl className="rc-board-figures">
      <Figure
        label={figures.invited}
        value={String(rows.length)}
        note={interpolate(figures.since, { day: formatDay(first) })}
      />
      <Figure
        label={figures.done}
        value={String(done.length)}
        note={`${plural(waiting.length, figures.waiting)}${plural(expired.length, figures.expired)}`}
      />
      <Figure
        label={figures.passed}
        value={mark === null ? '—' : String(done.filter((row) => (row.score ?? 0) >= mark).length)}
        note={mark === null ? figures.noMark : interpolate(figures.mark, { score: formatScore(mark) })}
      />
      <Figure
        label={figures.advanced}
        value={String(rows.filter((row) => row.decision === 'advanced').length)}
        note={plural(done.filter((row) => row.decision === 'open').length, figures.open)}
      />
    </dl>
  )
}

export function CallBoardView({
  rows,
  openingId,
  onOpening,
  client,
  onRenewed,
  averages = null,
}: {
  averages?: TeamAverages | null
  rows: readonly CallBoardRow[]
  openingId: string
  onOpening: (id: string) => void
  client: CallLinkClient
  onRenewed: () => void
}) {
  const [linking, setLinking] = useState<CallBoardRow | null>(null)
  const [said, setSaid] = useState('')
  const openings = openingsOf(rows)
  const chosen = openings.find((opening) => opening.id === openingId) ?? openings[0]
  const shown = useMemo(() => (chosen ? rowsOfOpening(rows, chosen.id) : []), [rows, chosen])
  const columns = useMemo(() => columnsFor(shown, averages, setLinking), [shown, averages])
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={messages.assessments.title}
        title={text.nav.title}
        summary={plural(shown.length, text.summary)}
        actions={
          chosen ? (
            <Select
              label={text.opening}
              hideLabel
              value={chosen.id}
              options={openings.map(({ id, title }) => ({ value: id, label: title }))}
              onChange={onOpening}
            />
          ) : null
        }
      />
      <CallNav place="candidates" />
      {chosen ? (
        <>
          <Figures rows={shown} />
          <p className="rc-plan-status" role="status">
            {said}
          </p>
          <TeamAveragesLine averages={averages} rows={shown} />
          <DataTable
            className="e-stack"
            columns={columns}
            rows={shown}
            rowId={(row) => row.trialId}
            pageSize={PAGE_SIZE}
          />
          {linking ? (
            <CallLinkDialog
              key={linking.trialId}
              row={linking}
              client={client}
              onClose={() => setLinking(null)}
              onSent={(message) => {
                setLinking(null)
                setSaid(message)
                onRenewed()
              }}
            />
          ) : null}
        </>
      ) : (
        <EmptyState icon={Phone} title={text.empty.title} text={text.empty.text} />
      )}
    </div>
  )
}

export function CallBoardPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getCallBoard(), [client])
  const { state, reload, replace } = useLoader(load)
  const refresh = useCallback(() => {
    load().then(replace, reload)
  }, [load, replace, reload])
  const [filters, change] = useUrlFilters({ opening: '' })
  const [averages, setAverages] = useState<TeamAverages | null>(null)

  useEffect(() => {
    let live = true
    client.getTeamAverages().then(
      (found) => live && setAverages(found),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [client])

  useEffect(() => {
    document.title = pageTitle(text.nav.title)
  }, [])

  const body = () => {
    if (state.status === 'loading')
      return <CardListBones eyebrow={messages.assessments.title} title={text.nav.title} />
    if (state.status === 'ready')
      return (
        <CallBoardView
          rows={state.data}
          openingId={filters.opening}
          onOpening={(opening) => change({ opening })}
          client={client}
          onRenewed={refresh}
          averages={averages}
        />
      )
    if (state.error instanceof ApiError && state.error.status === 403)
      return (
        <div className="e-body">
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        </div>
      )
    return <LoadError onRetry={reload} />
  }
  return (
    <>
      <CallHeader place="candidates" />
      {body()}
    </>
  )
}
