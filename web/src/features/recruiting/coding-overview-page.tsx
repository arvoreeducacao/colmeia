import { LockKey } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useId } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import type { CodingBoard, CodingBoardRow, CodingBoardSet } from './api/schemas.js'
import { LiveNowSection } from './challenges-page.js'
import { formatDollars } from './coding.js'
import {
  boardLine,
  boardPath,
  challengeNames,
  expiresIn,
  reviewQueue,
  rowsOf,
  waitingInvites,
} from './coding-board.js'
import { CodingHeader, CodingNav, codingInvitePath, codingSessionsPath } from './coding-nav.js'
import { QuickInvite } from './coding-quick-invite.js'
import { formatWhen } from './format.js'
import { messages } from './messages.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.codingBoard
const MAX_WAITING = 6
const MAX_SETS = 6

export function Figure({
  label,
  value,
  note,
  help,
}: {
  label: string
  value: string
  note: string
  help?: string
}) {
  return (
    <div className="rc-board-figure">
      <dt>
        {label}
        {help ? <HelpTip label={label} text={help} /> : null}
      </dt>
      <dd>
        <b className="e-num">{value}</b>
        <span>{note}</span>
      </dd>
    </div>
  )
}

function Figures({ board }: { board: CodingBoard }) {
  const { spentUsd, limitUsd } = board.month
  const review = rowsOf(board.rows, 'review')
  const live = rowsOf(board.rows, 'live')
  return (
    <dl className="rc-board-figures">
      <Figure
        label={text.figures.invited}
        value={String(board.week.invited)}
        note={plural(board.week.notStarted, text.figures.notStarted)}
      />
      <Figure
        label={text.figures.live}
        value={String(live.length)}
        note={plural(rowsOf(board.rows, 'waiting').length, text.figures.waiting)}
      />
      <Figure
        label={text.figures.review}
        value={String(review.length)}
        note={plural(reviewQueue(board.rows).length, text.figures.mine)}
      />
      <Figure
        label={text.figures.spend}
        value={formatDollars(spentUsd)}
        note={interpolate(text.figures.limit, {
          percent: Math.round((spentUsd / limitUsd) * 100),
          limit: formatDollars(limitUsd),
        })}
      />
    </dl>
  )
}

function Section({
  title,
  count,
  more,
  children,
}: {
  title: string
  count?: number
  more?: { label: string; to: string }
  children: ReactNode
}) {
  const id = useId()
  return (
    <section className="rc-board-section" aria-labelledby={id}>
      <header>
        <h2 id={id} className="rc-h">
          {title} {count ? <span className="rc-h-count e-muted e-num">{count}</span> : null}
        </h2>
        {more ? (
          <Link className="rc-board-more" to={more.to}>
            {more.label}
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  )
}

function Row({
  row,
  middle,
  when,
  soon = false,
  action,
}: {
  row: CodingBoardRow
  middle: ReactNode
  when: string
  soon?: boolean
  action: string
}) {
  return (
    <li className="rc-board-row">
      <Avatar name={row.candidateName} />
      <span className="rc-board-who">
        <Link
          to={boardPath(row)}
          aria-label={interpolate(text.actionFor, { action, name: row.candidateName })}
        >
          {row.candidateName}
        </Link>
        <small>{row.openingTitle}</small>
      </span>
      <span className="rc-board-what">{challengeNames(row)}</span>
      <span>{middle}</span>
      <span className={soon ? 'rc-board-when is-soon' : 'rc-board-when'}>{when}</span>
      <ButtonLink size="sm" to={boardPath(row)} tabIndex={-1} aria-hidden="true">
        {action}
      </ButtonLink>
    </li>
  )
}

function ReviewQueue({ rows, now }: { rows: readonly CodingBoardRow[]; now: Date }) {
  const queue = reviewQueue(rows)
  return (
    <Section
      title={text.queue.title}
      count={queue.length}
      more={{ label: text.queue.all, to: `${codingSessionsPath}?state=review` }}
    >
      {queue.length === 0 ? (
        <ListEmpty title={text.queue.empty} />
      ) : (
        <ul className="rc-board-rows">
          {queue.map((row) => (
            <Row
              key={row.trialId}
              row={row}
              middle={
                <Chip outlined>
                  {row.checks
                    ? interpolate(text.tests, { passed: row.passed, total: row.checks })
                    : text.noTests}
                </Chip>
              }
              when={
                row.finishedAt ? interpolate(text.finished, { when: formatWhen(row.finishedAt, now) }) : ''
              }
              action={text.queue.action}
            />
          ))}
        </ul>
      )}
    </Section>
  )
}

function Waiting({ rows, now }: { rows: readonly CodingBoardRow[]; now: Date }) {
  const waiting = waitingInvites(rows)
  if (!waiting.length) return null
  return (
    <Section
      title={text.waiting.title}
      count={waiting.length}
      more={{ label: text.waiting.all, to: `${codingSessionsPath}?state=waiting` }}
    >
      <ul className="rc-board-rows">
        {waiting.slice(0, MAX_WAITING).map((row) => {
          const { label, soon } = expiresIn(row, now)
          return (
            <Row
              key={row.trialId}
              row={row}
              middle={<Chip outlined>{messages.coding.plan.formats[row.format]}</Chip>}
              when={label}
              soon={soon}
              action={text.waiting.action}
            />
          )
        })}
      </ul>
    </Section>
  )
}

function Sets({ sets, now }: { sets: readonly CodingBoardSet[]; now: Date }) {
  return (
    <Section title={text.sets.title} more={{ label: text.sets.all, to: codingSessionsPath }}>
      {sets.length === 0 ? (
        <ListEmpty title={text.sets.empty} />
      ) : (
        <table className="e-tbl e-data e-stack">
          <thead>
            <tr>
              <th scope="col">{text.sets.challenges}</th>
              {text.sets.steps.map((step) => (
                <th key={step} scope="col" className="e-num">
                  {step}
                </th>
              ))}
              <th scope="col">
                <span className="e-visually-hidden">{text.sets.again}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sets.slice(0, MAX_SETS).map((set) => (
              <tr key={set.challenges.join('\n')}>
                <td data-label={text.sets.challenges}>
                  <span className="rc-board-who">
                    <b>{set.challenges.join(', ')}</b>
                    <small>
                      {interpolate(text.sets.last, {
                        count: plural(set.challenges.length, text.sets.size),
                        when: formatWhen(set.lastInvitedAt, now),
                      })}
                    </small>
                  </span>
                </td>
                {[set.invited, set.took, set.reviewed, set.advanced].map((value, index) => (
                  <td key={text.sets.steps[index]} data-label={text.sets.steps[index]} className="e-num">
                    {value}
                  </td>
                ))}
                <td className="rc-board-again">
                  <ButtonLink
                    size="sm"
                    to={`${codingInvitePath}?repeat=${set.lastTrialId}`}
                    aria-label={interpolate(text.sets.againFor, { challenges: set.challenges.join(', ') })}
                  >
                    {text.sets.again}
                  </ButtonLink>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

export function CodingOverviewView({
  board,
  now,
  live,
  quick,
}: {
  board: CodingBoard
  now: Date
  live?: ReactNode
  quick?: ReactNode
}) {
  const next = reviewQueue(board.rows)[0]
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={messages.assessments.title}
        title={text.nav.title}
        summary={boardLine(board)}
        actions={
          <>
            <ButtonLink variant={next ? undefined : 'primary'} to={codingInvitePath}>
              {messages.codingInvite.action}
            </ButtonLink>
            {next ? (
              <ButtonLink variant="primary" to={boardPath(next)}>
                {interpolate(text.reviewNext, { name: next.candidateName.split(' ')[0] ?? '' })}
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <CodingNav place="overview" />
      <Figures board={board} />
      {live}
      <ReviewQueue rows={board.rows} now={now} />
      <Waiting rows={board.rows} now={now} />
      <Sets sets={board.sets} now={now} />
      {quick}
    </div>
  )
}

export function CodingBoardPage({
  place,
  children,
}: {
  place: 'overview' | 'sessions'
  children: (board: CodingBoard, reload: () => void) => ReactNode
}) {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getCodingBoard(), [client])
  const { state, reload } = useLoader(load)
  const title = place === 'overview' ? text.nav.title : text.nav.places.sessions
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  const forbidden = state.status === 'error' && state.error instanceof ApiError && state.error.status === 403
  return (
    <>
      <CodingHeader place={place} />
      <h1 className="e-visually-hidden">{title}</h1>
      {state.status === 'loading' ? (
        <BoardLoading
          eyebrow={messages.assessments.title}
          title={title}
          shape="table"
          columns={place === 'overview' ? 6 : 5}
          tabs
          stats={place === 'overview' ? 4 : 0}
        />
      ) : state.status === 'ready' ? (
        children(state.data, reload)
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

export function CodingOverviewPage() {
  const { client } = useRecruiting()
  return (
    <CodingBoardPage place="overview">
      {(board, reload) => (
        <CodingOverviewView
          board={board}
          now={new Date()}
          live={<LiveNowSection />}
          quick={<QuickInvite client={client} onSent={reload} />}
        />
      )}
    </CodingBoardPage>
  )
}
