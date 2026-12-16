import {
  CheckCircle,
  MagnifyingGlass,
  Minus,
  MinusCircle,
  PlusCircle,
  Sparkle,
  X,
} from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import {
  type AccessBoard,
  type AccessRow,
  type Cell,
  completeLeftovers,
  completeTask,
  loadBoard,
} from './api.js'
import {
  filterPeople,
  isChanging,
  isFiltering,
  leftoversReasons,
  noFilter,
  type PeopleFilter,
  packagePositions,
  staffedPositions,
  subtitle,
  systemSummaries,
} from './board-view.js'
import { SystemIcon } from './icons.js'
import { messages } from './messages.js'
import { NewSystemForm } from './new-system-form.js'
import { PackageEditor } from './package-editor.js'

export type View = 'people' | 'systems'

const cellIcons = { has: CheckCircle, add: PlusCircle, remove: MinusCircle, none: Minus } as const

function CellMark({ state }: { state: Cell }) {
  const Icon = cellIcons[state]
  return (
    <Icon
      aria-hidden="true"
      weight={state === 'none' ? 'regular' : 'fill'}
      className={`ac-mark ac-${state}`}
    />
  )
}

export function Leftovers({ board, onDone }: { board: AccessBoard; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const count = board.leftovers.taskIds.length
  if (count === 0) return null
  const remove = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await completeLeftovers(board.leftovers.taskIds)
      onDone()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="ac-nudge" aria-labelledby="ac-nudge-title">
      <Sparkle aria-hidden="true" weight="fill" className="ac-nudge-icon" />
      <p id="ac-nudge-title">
        <b>{plural(count, messages.leftovers.count)}</b> · {leftoversReasons(board)}
      </p>
      <Button variant="primary" disabled={busy} onClick={() => void remove()}>
        {busy ? messages.leftovers.removing : plural(count, messages.leftovers.remove)}
      </Button>
      {failed ? (
        <p className="ac-error" role="alert">
          {messages.leftovers.failed}
        </p>
      ) : null}
    </section>
  )
}

export function Legend() {
  return (
    <ul className="ac-legend" aria-label={messages.legend.label}>
      {(['has', 'add', 'remove', 'none'] as const).map((state) => (
        <li key={state}>
          <CellMark state={state} />
          {messages.legend[state]}
        </li>
      ))}
    </ul>
  )
}

function MatrixCell({
  row,
  systemId,
  systemName,
  onDone,
}: {
  row: AccessRow
  systemId: string
  systemName: string
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const state = row.cells[systemId] ?? 'none'
  const taskId = row.tasks[systemId]
  if (!taskId || (state !== 'add' && state !== 'remove')) {
    return (
      <td className="ac-cell">
        <CellMark state={state} />
        <span className="e-visually-hidden">{messages.legend[state]}</span>
      </td>
    )
  }
  const label = interpolate(state === 'add' ? messages.matrix.markGranted : messages.matrix.markRevoked, {
    system: systemName,
    name: row.name,
  })
  const done = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await completeTask(taskId)
      onDone()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <td className="ac-cell">
      <button
        type="button"
        className="ac-cell-button"
        title={label}
        disabled={busy}
        onClick={() => void done()}
      >
        <CellMark state={state} />
        <span className="e-visually-hidden">
          {messages.legend[state]}. {label}
        </span>
      </button>
      {failed ? (
        <span className="ac-error" role="alert">
          {messages.matrix.failed}
        </span>
      ) : null}
    </td>
  )
}

export function PeopleSearch({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  return (
    <label className="ac-search">
      <MagnifyingGlass aria-hidden="true" />
      <span className="e-visually-hidden">{messages.filters.search}</span>
      <input
        type="search"
        placeholder={messages.filters.search}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
    </label>
  )
}

export function PeopleToolbar({
  board,
  filter,
  onFilter,
  count,
}: {
  board: AccessBoard
  filter: PeopleFilter
  onFilter: (filter: PeopleFilter) => void
  count: number
}) {
  const filtering = isFiltering(filter)
  const changing = board.people.filter(isChanging).length
  return (
    <fieldset className="e-toolbar">
      <legend className="e-visually-hidden">{messages.filters.label}</legend>
      <Select
        label={messages.filters.position}
        hideLabel
        size="sm"
        className="ac-filter"
        value={filter.positionId ?? ''}
        options={[{ value: '', label: messages.filters.allPositions }, ...staffedPositions(board)]}
        onChange={(positionId) => onFilter({ ...filter, positionId: positionId || null })}
      />
      <Select
        label={messages.filters.status}
        hideLabel
        size="sm"
        className="ac-filter ac-filter-status"
        value={filter.changing ? 'changing' : 'everyone'}
        options={statusOptions(changing)}
        onChange={(status) => onFilter({ ...filter, changing: status === 'changing' })}
      />
      {filtering ? (
        <button type="button" className="e-toolbar-clear" onClick={() => onFilter(noFilter)}>
          <X aria-hidden="true" />
          {messages.filters.clear}
        </button>
      ) : null}
      <span className="e-toolbar-count e-num">{plural(count, messages.filters.count)}</span>
    </fieldset>
  )
}

export function PeopleMatrix({
  board,
  rows = board.people,
  onDone,
}: {
  board: AccessBoard
  rows?: AccessRow[]
  onDone: () => void
}) {
  if (board.people.length === 0) return <p className="e-muted">{messages.matrix.empty}</p>
  if (rows.length === 0) return <p className="ac-note">{messages.filters.noMatch}</p>
  return (
    <div className="ac-scroll">
      <table className="ac-matrix">
        <caption className="e-visually-hidden">{messages.matrix.caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="ac-person-h">
              {messages.matrix.person}
            </th>
            {board.systems.map((system) => (
              <th key={system.id} scope="col" className="ac-sys-h">
                <SystemIcon icon={system.icon} />
                {system.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const line = subtitle(board, row)
            return (
              <tr key={row.id}>
                <th scope="row" className="ac-person">
                  <span className="e-who">
                    <Avatar name={row.name} />
                    <div>
                      <b>{row.name}</b>
                      <span className={line.warn ? 'ac-warn' : undefined}>{line.text}</span>
                    </div>
                  </span>
                </th>
                {board.systems.map((system) => (
                  <MatrixCell
                    key={system.id}
                    row={row}
                    systemId={system.id}
                    systemName={system.name}
                    onDone={onDone}
                  />
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function SystemsList({ board, onChanged }: { board: AccessBoard; onChanged: () => void }) {
  return (
    <>
      <NewSystemForm board={board} onSaved={onChanged} />
      {board.systems.length === 0 ? <p className="e-muted">{messages.systems.empty}</p> : null}
      <ul className="ac-systems">
        {systemSummaries(board).map((system) => (
          <li key={system.id} className="e-card ac-system">
            <h2 className="ac-system-h">
              <SystemIcon icon={system.icon} />
              {system.name}
            </h2>
            <p className="e-muted">{plural(system.holders, messages.systems.people)}</p>
            {system.adding.length ? (
              <p className="ac-system-line">
                <CellMark state="add" />
                <span>
                  <b>{messages.systems.adding}</b> {system.adding.join(', ')}
                </span>
              </p>
            ) : null}
            {system.removing.length ? (
              <p className="ac-system-line">
                <CellMark state="remove" />
                <span>
                  <b>{messages.systems.removing}</b> {system.removing.join(', ')}
                </span>
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  )
}

export function statusOptions(changing: number) {
  return [
    { value: 'everyone', label: messages.filters.everyone },
    { value: 'changing', label: `${messages.filters.changing} (${changing})` },
  ]
}

export function Packages({ board, onChanged }: { board: AccessBoard; onChanged: () => void }) {
  const positions = packagePositions(board)
  const [selected, setSelected] = useState(positions[0]?.id ?? '')
  const [editing, setEditing] = useState(false)
  if (positions.length === 0) {
    return (
      <aside className="ac-side" aria-labelledby="ac-packages">
        <h2 className="ac-side-h" id="ac-packages">
          {messages.packages.title}
        </h2>
        <p className="e-muted">{messages.packages.empty}</p>
      </aside>
    )
  }
  const items = board.packages.find((item) => item.positionId === selected)?.items ?? []
  const position = positions.find((item) => item.id === selected)
  const pick = (positionId: string) => {
    setSelected(positionId)
    setEditing(false)
  }
  return (
    <aside className="ac-side" aria-labelledby="ac-packages">
      <h2 className="ac-side-h" id="ac-packages">
        {messages.packages.title}
      </h2>
      <Select
        label={messages.packages.pick}
        hideLabel
        value={selected}
        options={positions.map((item) => ({ value: item.id, label: item.title }))}
        onChange={pick}
      />
      {editing && position ? (
        <PackageEditor
          key={position.id}
          board={board}
          position={position}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            onChanged()
          }}
        />
      ) : items.length === 0 ? (
        <>
          <p className="e-muted">{messages.packages.emptyPackage}</p>
          <Button className="ac-edit" onClick={() => setEditing(true)}>
            {messages.packages.build}
          </Button>
        </>
      ) : (
        <ul className="ac-package">
          {items.map((item) => {
            const system = board.systems.find((entry) => entry.id === item.systemId)
            return (
              <li key={item.systemId}>
                <SystemIcon icon={system?.icon ?? null} />
                {system?.name ?? item.systemId}
                {item.scope ? <small>{item.scope}</small> : null}
              </li>
            )
          })}
        </ul>
      )}
      {!editing && items.length > 0 ? (
        <Button size="sm" variant="quiet" className="ac-edit" onClick={() => setEditing(true)}>
          {messages.packages.edit}
        </Button>
      ) : null}
    </aside>
  )
}

export function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <fieldset className="e-seg">
      <legend className="e-visually-hidden">{messages.views.label}</legend>
      {(['people', 'systems'] as const).map((option) => (
        <button
          key={option}
          type="button"
          className={option === view ? 'on' : undefined}
          aria-pressed={option === view}
          onClick={() => onChange(option)}
        >
          {messages.views[option]}
        </button>
      ))}
    </fieldset>
  )
}

export function AccessBoardView({
  board,
  view,
  filter = noFilter,
  onFilter = () => undefined,
  onChanged,
}: {
  board: AccessBoard
  view: View
  filter?: PeopleFilter
  onFilter?: (filter: PeopleFilter) => void
  onChanged: () => void
}) {
  const rows = filterPeople(board, filter)
  const filtering = isFiltering(filter)
  return (
    <>
      <Leftovers board={board} onDone={onChanged} />
      <div className="ac-grid">
        <section className="ac-main" aria-label={messages.views[view]}>
          {view === 'people' ? (
            <>
              {board.people.length > 0 ? (
                <PeopleToolbar board={board} filter={filter} onFilter={onFilter} count={rows.length} />
              ) : null}
              <p className="e-visually-hidden" role="status">
                {filtering ? plural(rows.length, messages.filters.results) : ''}
              </p>
              <Legend />
              <PeopleMatrix board={board} rows={rows} onDone={onChanged} />
            </>
          ) : (
            <SystemsList board={board} onChanged={onChanged} />
          )}
        </section>
        <Packages board={board} onChanged={onChanged} />
      </div>
    </>
  )
}

export function AccessPage() {
  const [view, setView] = useState<View>('people')
  const [filter, setFilter] = useState<PeopleFilter>(noFilter)
  const [load, setLoad] = useState(() => loadBoard)
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadBoard(signal)), [])
  return (
    <>
      <PageHeader
        title={messages.title}
        actions={
          <>
            {view === 'people' ? (
              <PeopleSearch query={filter.query} onQuery={(query) => setFilter({ ...filter, query })} />
            ) : null}
            <ViewSwitch view={view} onChange={setView} />
          </>
        }
      />
      <div className="e-body ac">
        <ResourceView resource={resource} loading={messages.loading} shape="table" error={messages.failure}>
          {(board) => (
            <AccessBoardView
              board={board}
              view={view}
              filter={filter}
              onFilter={setFilter}
              onChanged={reload}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
