import { useCallback, useMemo } from 'react'
import { Link } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { byText, DataTable, dataColumns } from '../../ui/data-table.js'
import type { OpeningDetail, OpeningPerson } from './api/schemas.js'
import { formatRelativeTime } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { stageName } from './rejections-page.js'
import { useLoader } from './use-loader.js'

const text = messages.closedPeople

type OpeningRef = Pick<OpeningDetail, 'id' | 'stages'>
type Person = OpeningPerson & { status: keyof typeof text.status }

export const notRejected = (people: readonly OpeningPerson[]): Person[] =>
  people.filter((person): person is Person => person.status !== 'rejected')

function peopleColumns(opening: OpeningRef, now: Date) {
  const column = dataColumns<Person>()
  const c = text.columns
  return column.columns([
    column.accessor((row) => row.candidate.name, {
      id: 'candidate',
      header: c.candidate,
      sortFn: byText,
      meta: { label: c.candidate },
      cell: ({ row }) => (
        <Link
          className="rc-rj-name"
          to={`/openings/${opening.id}/applications/${row.original.id}`}
          aria-label={interpolate(text.openApplication, { name: row.original.candidate.name })}
        >
          {row.original.candidate.name}
        </Link>
      ),
    }),
    column.accessor((row) => stageName(row.stage, opening.stages), {
      id: 'stage',
      header: c.stage,
      sortFn: byText,
      meta: { label: c.stage },
    }),
    column.accessor((row) => text.status[row.status], {
      id: 'status',
      header: c.status,
      sortFn: byText,
      meta: { label: c.status },
    }),
    column.accessor((row) => row.createdAt, {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) => (
        <time className="rc-rj-when" dateTime={row.original.createdAt}>
          {formatRelativeTime(row.original.createdAt, now)}
        </time>
      ),
    }),
  ])
}

export function ClosedPeople({
  opening,
  people,
  now,
}: {
  opening: OpeningRef
  people: readonly OpeningPerson[]
  now: Date
}) {
  const columns = useMemo(() => peopleColumns(opening, now), [opening, now])
  const rows = useMemo(() => notRejected(people), [people])
  if (rows.length === 0) return null
  return (
    <section className="rc-closed-people" aria-labelledby="rc-closed-people">
      <h2 id="rc-closed-people" className="rc-h">
        {text.title}
      </h2>
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(row) => row.id}
        initialSorting={[{ id: 'when', desc: true }]}
        pageSize={50}
      />
    </section>
  )
}

export function ClosedPeopleSection({ opening }: { opening: OpeningRef }) {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listOpeningPeople(opening.id), [client, opening.id])
  const { state } = useLoader(load)
  const now = useMemo(() => new Date(), [])
  return state.status === 'ready' ? <ClosedPeople opening={opening} people={state.data} now={now} /> : null
}
