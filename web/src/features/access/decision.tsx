import { type ReactNode, useState } from 'react'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type AccessBoard, type LeftoverRemoval, removeLeftovers } from './api.js'
import { type Lane, type Todo, todos } from './board-view.js'
import { heroPeople, type LeftoverEntry, type LeftoverPerson, leftoverEntries } from './leftovers-view.js'
import { messages } from './messages.js'
import { readingSummary } from './systems-view.js'

export const systemsPath = '/access/systems'
export const unregisteredPath = '/access/unregistered'

export function leftDate(value: string | null, today: Date = new Date()): string {
  if (!value) return messages.decision.undated
  const short = formatCalendarDate(value)
  return value.slice(0, 4) === String(today.getFullYear()) ? short : `${short} de ${value.slice(0, 4)}`
}

const howLabel = (by: LeftoverEntry['by']) => messages.decision.how[by]

function How({ by }: { by: LeftoverEntry['by'] }) {
  if (by === 'email') return <span className="e-muted">{howLabel(by)}</span>
  return (
    <span className="ac-how is-loose">
      <StatusDot status="warn" />
      {howLabel(by)}
    </span>
  )
}

function HeroTable({ people }: { people: LeftoverPerson[] }) {
  const t = messages.decision
  return (
    <table className="ac-hero-table">
      <thead>
        <tr className="ac-hero-headrow">
          <th scope="col" className="ac-hero-cell ac-hero-col">
            {t.columns.person}
          </th>
          <th scope="col" className="ac-hero-cell ac-hero-col">
            {t.columns.left}
          </th>
          <th scope="col" className="ac-hero-cell ac-hero-col">
            {t.columns.systems}
          </th>
          <th scope="col" className="ac-hero-cell ac-hero-col">
            {t.columns.how}
          </th>
        </tr>
      </thead>
      <tbody>
        {people.map((person) => (
          <tr key={person.personId} className="ac-hero-row">
            <th scope="row" className="ac-hero-cell ac-hero-name">
              {person.name}
            </th>
            <td className="ac-hero-cell ac-hero-value">{leftDate(person.leftOn)}</td>
            <td className="ac-hero-cell ac-hero-value">{person.systems.join(', ')}</td>
            <td className="ac-hero-cell ac-hero-value">
              <How by={person.by} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function LeftoversHero({ board, onLane }: { board: AccessBoard; onLane: (lane: Lane) => void }) {
  const t = messages.decision
  const entries = leftoverEntries(board)
  const people = new Set(entries.map((entry) => entry.personId)).size
  const exact = entries.filter((entry) => entry.by === 'email').length
  const loose = entries.length - exact
  const shown = heroPeople(entries)
  const rest = people - shown.length
  return (
    <section className="e-card ac-hero" aria-labelledby="ac-hero-title">
      <div className="ac-hero-head">
        <div>
          <h2 className="ac-hero-title" id="ac-hero-title">
            {interpolate(t.hero.title, {
              people: plural(people, t.hero.people),
              accesses: plural(entries.length, t.hero.accesses),
            })}
          </h2>
          {exact > 0 ? <p className="ac-hero-detail">{plural(exact, t.hero.exact)}</p> : null}
        </div>
        <Button variant="primary" onClick={() => onLane('remove')}>
          {t.hero.action}
        </Button>
      </div>
      {loose > 0 ? (
        <p className="ac-hero-warn">
          <StatusDot status="warn" />
          {plural(loose, t.hero.loose)}
        </p>
      ) : null}
      <HeroTable people={shown} />
      {rest > 0 ? (
        <p className="ac-hero-more">
          <span className="e-muted">{plural(rest, t.hero.more)}</span>
          <Button variant="tertiary" size="sm" onClick={() => onLane('remove')}>
            {t.hero.seeAll}
          </Button>
        </p>
      ) : null}
    </section>
  )
}

export function ReadingLine({ board }: { board: AccessBoard }) {
  const t = messages.decision.reading
  const summary = readingSummary(board)
  if (summary.total === 0) return null
  const time = summary.latest
    ? new Date(summary.latest).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : null
  const base = interpolate(time ? t.line : t.lineUnread, {
    read: String(summary.read),
    total: plural(summary.total, t.systems),
    time: time ?? '',
  })
  return (
    <p className="ac-reading-line">
      <StatusDot status={summary.problems > 0 ? 'warn' : 'ok'} />
      <span>{summary.problems > 0 ? `${base}, ${plural(summary.problems, t.problems)}` : base}</span>
      <ButtonLink to={systemsPath} variant="tertiary" size="sm">
        {t.see}
      </ButtonLink>
    </p>
  )
}

export function DecisionView({
  board,
  renderTodo,
  onLane,
  empty,
}: {
  board: AccessBoard
  renderTodo: (todo: Todo, primary: boolean) => ReactNode
  onLane: (lane: Lane) => void
  empty: ReactNode
}) {
  const list = todos(board)
  const hasHero = board.leftovers.accounts.length > 0
  const others = hasHero ? list.filter((todo) => todo.kind !== 'leftovers' || todo.marked > 0) : list
  return (
    <>
      {hasHero ? <LeftoversHero board={board} onLane={onLane} /> : null}
      {others.length > 0 ? (
        <section className="ac-also" aria-labelledby="ac-also-title">
          <h2 className="ac-also-title" id="ac-also-title">
            {hasHero ? messages.decision.also : messages.todo.title}
          </h2>
          <ul className="ac-todo-list">
            {others.map((todo, index) => renderTodo(todo, !hasHero && index === 0))}
          </ul>
        </section>
      ) : null}
      {!hasHero && others.length === 0 ? empty : null}
      <ReadingLine board={board} />
    </>
  )
}

const column = dataColumns<LeftoverEntry>()

const reviewColumns = () => {
  const t = messages.decision.columns
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'person',
      header: t.person,
      sortFn: byText,
      meta: { label: t.person },
      cell: ({ row }) => <b>{row.original.name}</b>,
    }),
    column.accessor((row) => row.leftOn ?? '', {
      id: 'left',
      header: t.left,
      sortFn: byText,
      meta: { label: t.left },
      cell: ({ row }) => leftDate(row.original.leftOn),
    }),
    column.accessor((row) => row.system, {
      id: 'system',
      header: t.system,
      sortFn: byText,
      meta: { label: t.system },
    }),
    column.accessor((row) => row.account, {
      id: 'account',
      header: t.account,
      meta: { label: t.account },
      cell: ({ row }) => <span className="ac-account">{row.original.account}</span>,
    }),
    column.accessor((row) => row.by, {
      id: 'how',
      header: t.how,
      sortFn: byText,
      meta: { label: t.how },
      cell: ({ row }) => <How by={row.original.by} />,
    }),
  ])
}

export function ReviewLeftovers({ board, onChanged }: { board: AccessBoard; onChanged: () => void }) {
  const t = messages.decision.review
  const entries = leftoverEntries(board)
  const exact = entries.filter((entry) => entry.by === 'email').length
  const people = new Set(entries.map((entry) => entry.personId)).size
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<LeftoverRemoval | null>(null)
  const [failed, setFailed] = useState(false)
  const remove = async () => {
    setBusy(true)
    setFailed(false)
    try {
      setResult(await removeLeftovers())
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="ac-review" aria-labelledby="ac-review-title">
      <div className="ac-hero-head">
        <div>
          <h2 className="ac-hero-title" id="ac-review-title">
            {interpolate(messages.decision.hero.title, {
              people: plural(people, messages.decision.hero.people),
              accesses: plural(entries.length, messages.decision.hero.accesses),
            })}
          </h2>
          <p className="ac-hero-detail">{t.detail}</p>
        </div>
        {exact > 0 ? (
          <Button variant="primary" disabled={busy} onClick={() => void remove()}>
            {busy ? t.busy : plural(exact, t.action)}
          </Button>
        ) : null}
      </div>
      {result ? (
        <p className="ac-review-result" role="status">
          {[
            plural(result.done, t.result.done),
            result.byHand > 0 ? plural(result.byHand, t.result.byHand) : null,
            result.failed > 0 ? plural(result.failed, t.result.failed) : null,
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      ) : null}
      {failed ? (
        <p className="ac-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      <DataTable
        className="ac-review-table"
        columns={reviewColumns()}
        rows={entries}
        rowId={(row) => `${row.personId} ${row.systemId}`}
        pageSize={25}
        empty={<TableEmpty title={t.empty} />}
      />
    </section>
  )
}
