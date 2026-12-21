import {
  CheckCircle,
  CircleNotch,
  GearSix,
  type Icon,
  MagnifyingGlass,
  MinusCircle,
  Plug,
  PlusCircle,
  SquaresFour,
  WarningCircle,
} from '@phosphor-icons/react'
import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { prefersReducedMotion } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { Dialog } from '../../ui/dialog.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import {
  type AccessBoard,
  type AccessRow,
  completeLeftovers,
  completeTask,
  loadBoard,
  loadExecutor,
  type Reading,
} from './api.js'
import {
  filterPeople,
  isFiltering,
  isRead,
  type Lane,
  laneCounts,
  laneOf,
  noFilter,
  type PeopleFilter,
  type PersonSystems,
  packagePositions,
  readLabel,
  staffedPositions,
  subtitle,
  systemSummaries,
  systemsHeld,
  systemsIn,
  type Todo,
  todos,
} from './board-view.js'
import { ExecutorPanel } from './executor-panel.js'
import { SystemIcon } from './icons.js'
import { messages } from './messages.js'
import { NewSystemForm } from './new-system-form.js'
import { PackageEditor } from './package-editor.js'

export type SetupTab = 'systems' | 'packages' | 'executor'

export type SetupStart = { tab: SetupTab; positionId?: string; editing?: boolean }

type System = AccessBoard['systems'][number]

const shownPeople = 3

function PeopleFacts({ people }: { people: PersonSystems[] }) {
  const shown = people.slice(0, shownPeople)
  const rest = people.length - shown.length
  return (
    <ul className="ac-facts">
      {shown.map((person) => (
        <li key={person.id} className="ac-fact">
          {interpolate(messages.todo.person, { name: person.name, systems: person.systems.join(', ') })}
        </li>
      ))}
      {rest > 0 ? <li className="ac-fact">{plural(rest, messages.todo.more)}</li> : null}
    </ul>
  )
}

function TodoRow({
  icon: IconComponent,
  tone,
  title,
  detail,
  children,
  action,
}: {
  icon: Icon
  tone: 'remove' | 'add' | 'setup' | 'done'
  title: string
  detail?: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <li className="ac-todo-row">
      <span className={`ac-todo-icon is-${tone}`} aria-hidden="true">
        <IconComponent weight="fill" />
      </span>
      <div className="ac-todo-text">
        <h3 className="ac-todo-title">{title}</h3>
        {detail ? <p className="ac-todo-detail">{detail}</p> : null}
        {children}
      </div>
      {action ? <div className="ac-todo-action">{action}</div> : null}
    </li>
  )
}

function LeftoversRow({
  todo,
  primary,
  board,
  onDone,
  onLane,
}: {
  todo: Extract<Todo, { kind: 'leftovers' }>
  primary: boolean
  board: AccessBoard
  onDone: () => void
  onLane: (lane: Lane) => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const t = messages.todo.leftovers
  const confirm = async () => {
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
    <TodoRow
      icon={MinusCircle}
      tone="remove"
      title={plural(todo.count, t.title)}
      detail={todo.reasons}
      action={
        todo.marked > 0 ? (
          <Button variant={primary ? 'primary' : 'default'} disabled={busy} onClick={() => void confirm()}>
            {busy ? t.busy : plural(todo.marked, t.action)}
          </Button>
        ) : (
          <Button variant={primary ? 'primary' : 'default'} onClick={() => onLane('remove')}>
            {t.see}
          </Button>
        )
      }
    >
      <PeopleFacts people={todo.people} />
      {todo.unsure > 0 ? <p className="ac-todo-detail is-warn">{plural(todo.unsure, t.unsure)}</p> : null}
      {todo.count > todo.marked ? <p className="ac-todo-detail">{t.read}</p> : null}
      {failed ? (
        <p className="ac-error" role="alert">
          {t.failed}
        </p>
      ) : null}
    </TodoRow>
  )
}

function TodoItem({
  todo,
  primary,
  board,
  onDone,
  onLane,
  onSetup,
}: {
  todo: Todo
  primary: boolean
  board: AccessBoard
  onDone: () => void
  onLane: (lane: Lane) => void
  onSetup: (start: SetupStart) => void
}) {
  const variant = primary ? 'primary' : 'default'
  if (todo.kind === 'leftovers')
    return <LeftoversRow todo={todo} primary={primary} board={board} onDone={onDone} onLane={onLane} />
  if (todo.kind === 'grants')
    return (
      <TodoRow
        icon={PlusCircle}
        tone="add"
        title={plural(todo.count, messages.todo.grants.title)}
        detail={todo.reasons}
        action={
          <Button variant={variant} onClick={() => onLane('add')}>
            {messages.todo.grants.action}
          </Button>
        }
      >
        <PeopleFacts people={todo.people} />
      </TodoRow>
    )
  if (todo.kind === 'systems')
    return (
      <TodoRow
        icon={SquaresFour}
        tone="setup"
        title={messages.todo.systems.title}
        detail={messages.todo.systems.detail}
        action={
          <Button variant={variant} onClick={() => onSetup({ tab: 'systems' })}>
            {messages.todo.systems.action}
          </Button>
        }
      >
        <ul className="ac-facts">
          <li className="ac-fact">{plural(todo.people, messages.todo.systems.people)}</li>
        </ul>
      </TodoRow>
    )
  const [first] = todo.positions
  const t = messages.todo.packages
  return (
    <TodoRow
      icon={SquaresFour}
      tone="setup"
      title={plural(todo.positions.length, t.title)}
      detail={first ? interpolate(plural(first.people, t.detail), { position: first.title }) : undefined}
      action={
        <Button
          variant={variant}
          onClick={() => onSetup({ tab: 'packages', positionId: first?.id, editing: true })}
        >
          {t.action}
        </Button>
      }
    />
  )
}

export function TodoList({
  board,
  onDone,
  onLane,
  onSetup,
}: {
  board: AccessBoard
  onDone: () => void
  onLane: (lane: Lane) => void
  onSetup: (start: SetupStart) => void
}) {
  const list = todos(board)
  return (
    <section className="e-card ac-todo" aria-labelledby="ac-todo-title">
      <h2 className="ac-card-h" id="ac-todo-title">
        {messages.todo.title}
        {list.length > 0 ? <span className="ac-count e-num">{list.length}</span> : null}
      </h2>
      <ul className="ac-todo-list">
        {list.length === 0 ? (
          <TodoRow
            icon={CheckCircle}
            tone="done"
            title={messages.todo.done.title}
            detail={messages.todo.done.detail}
          />
        ) : (
          list.map((todo, index) => (
            <TodoItem
              key={todo.kind}
              todo={todo}
              primary={index === 0}
              board={board}
              onDone={onDone}
              onLane={onLane}
              onSetup={onSetup}
            />
          ))
        )}
      </ul>
    </section>
  )
}

export const readSystems: Reading[] = [
  { id: 'google', name: 'Google Workspace', icon: 'google-logo' },
  { id: 'github', name: 'GitHub', icon: 'github-logo' },
  { id: 'aws', name: 'AWS', icon: 'cloud' },
  { id: 'slack', name: 'Slack', icon: 'slack-logo' },
  { id: 'arvore', name: 'Plataforma Árvore', icon: 'tree' },
  { id: 'metabase', name: 'Metabase', icon: 'chart-bar' },
  { id: 'posthog', name: 'PostHog', icon: 'chart-line-up' },
  { id: 'glitchtip', name: 'GlitchTip', icon: 'bug' },
  { id: 'hubspot', name: 'HubSpot', icon: 'handshake' },
  { id: 'cloudflare', name: 'Cloudflare', icon: 'shield-check' },
  { id: 'crm', name: 'CRM', icon: 'handshake' },
  { id: 'polen', name: 'Pólen', icon: 'flower' },
  { id: 'propolis', name: 'Própolis', icon: 'kanban' },
  { id: 'superautor', name: 'SuperAutor', icon: 'pencil' },
  { id: 'dokploy', name: 'Dokploy', icon: 'rocket' },
  { id: 'clickhouse', name: 'ClickHouse', icon: 'database' },
  { id: 'cloudflare-zero-trust', name: 'Cloudflare Zero Trust', icon: 'shield-check' },
  { id: 'pritunl', name: 'Pritunl', icon: 'lock' },
  { id: 'signoz', name: 'SigNoz', icon: 'pulse' },
  { id: 'mysql', name: 'Banco de dados', icon: 'database' },
  { id: 'onepassword', name: '1Password', icon: 'key' },
  { id: 'app-store-connect', name: 'App Store Connect', icon: 'app-store' },
  { id: 'google-play', name: 'Google Play Console', icon: 'google-play' },
  { id: 'pipedrive', name: 'Pipedrive', icon: 'handshake' },
].map((system): Reading => ({ ...system, state: 'off', readAt: null, reason: null, accounts: 0, strays: [] }))

const strayKinds = ['company', 'outside', 'service'] as const

function Strays({ list }: { list: readonly Reading[] }) {
  const t = messages.reading.strays
  const read = list.filter(isRead)
  if (read.length === 0) return null
  const all = read.flatMap((reading) => reading.strays.map((stray) => ({ ...stray, system: reading.name })))
  const company = all.filter((stray) => stray.kind === 'company')
  return (
    <div className="ac-reading-strays">
      <p className="ac-reading-strays-title">
        {t.title}
        <HelpTip label={t.helpLabel} text={t.help} align="end" />
      </p>
      {all.length === 0 ? (
        <p className="ac-reading-strays-none">{t.none}</p>
      ) : (
        <ul className="ac-facts">
          {strayKinds.map((kind) => {
            const count = all.filter((stray) => stray.kind === kind).length
            return count > 0 ? (
              <li key={kind} className="ac-fact">
                {plural(count, t.kinds[kind])}
              </li>
            ) : null
          })}
        </ul>
      )}
      {company.length > 0 ? (
        <details>
          <summary>{plural(company.length, t.see)}</summary>
          <ul className="ac-strays-list">
            {company.map((stray) => (
              <li key={`${stray.system} ${stray.label}`}>
                <span className="ac-stray-label">{stray.label}</span>
                <span className="ac-stray-name">{stray.system}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

export function AccountReading({ board }: { board?: AccessBoard }) {
  const t = messages.reading
  const list = board && board.reading.length > 0 ? board.reading : readSystems
  const anyRead = list.some(isRead)
  return (
    <section className="e-card ac-reading" aria-labelledby="ac-reading-title">
      <h2 className="ac-card-h" id="ac-reading-title">
        <Plug aria-hidden="true" className="ac-card-icon" />
        {t.title}
        <HelpTip label={t.helpLabel} text={anyRead ? t.helpOn : t.help} align="end" />
      </h2>
      <ul className="ac-reading-list">
        {list.map((reading) => (
          <li key={reading.id}>
            <div className="ac-reading-row">
              <SystemIcon icon={reading.icon} />
              <span className="ac-reading-name">{reading.name}</span>
              <span className={`ac-reading-state${reading.state === 'failed' ? ' is-failed' : ''}`}>
                {readLabel(reading)}
              </span>
            </div>
            {reading.state === 'off' && reading.reason ? (
              <p className="ac-reading-reason">{reading.reason}</p>
            ) : null}
          </li>
        ))}
      </ul>
      <Strays list={list} />
      {anyRead ? null : (
        <p className="ac-reading-next">
          {t.next}
          <span className="ac-reading-wait">{t.waiting}</span>
        </p>
      )}
    </section>
  )
}

function TaskButton({
  row,
  system,
  state,
  onDone,
}: {
  row: AccessRow
  system: System
  state: 'add' | 'remove'
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const taskId = row.tasks[system.id]
  const taskState = row.taskStates[system.id]
  const running = busy || taskState?.state === 'running'
  const errored = taskState?.state === 'error'
  const ButtonIcon = running
    ? CircleNotch
    : errored
      ? WarningCircle
      : state === 'add'
        ? PlusCircle
        : MinusCircle
  const params = { system: system.name, name: row.name }
  const label = interpolate(
    running
      ? messages.table.running
      : errored
        ? state === 'add'
          ? messages.table.retryGranted
          : messages.table.retryRevoked
        : state === 'add'
          ? messages.table.markGranted
          : messages.table.markRevoked,
    params,
  )
  if (!taskId)
    return (
      <span className={`ac-pill is-${state}`}>
        <ButtonIcon aria-hidden="true" weight="fill" />
        {system.name}
      </span>
    )
  const done = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await completeTask(taskId)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      onDone()
    }
  }
  const reason = errored ? (taskState?.error ?? null) : null
  return (
    <>
      <button
        type="button"
        className={`ac-pill ac-task is-${state}${running ? ' is-running' : ''}${errored ? ' is-error' : ''}`}
        title={label}
        aria-label={label}
        disabled={running}
        onClick={() => void done()}
      >
        <ButtonIcon aria-hidden="true" weight="fill" />
        {system.name}
      </button>
      {reason || failed ? (
        <span className="ac-error" role="alert">
          {reason ?? messages.table.failed}
        </span>
      ) : null}
    </>
  )
}

const column = dataColumns<AccessRow>()

export function accessColumns(board: AccessBoard, onDone: () => void) {
  const t = messages.table
  const tasks = (state: 'add' | 'remove') => (row: AccessRow) => {
    const systems = systemsIn(board, row, state)
    if (systems.length === 0) return null
    return (
      <span className="ac-pills">
        {systems.map((system) => (
          <TaskButton key={system.id} row={row} system={system} state={state} onDone={onDone} />
        ))}
      </span>
    )
  }
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'person',
      header: t.person,
      sortFn: byText,
      meta: { label: t.person },
      cell: ({ row }) => {
        const line = subtitle(board, row.original)
        return (
          <div className="e-who ac-who">
            <Avatar name={row.original.name} personId={row.original.id} />
            <div>
              <b>{row.original.name}</b>
              <span className={line.warn ? 'ac-warn' : undefined}>{line.text}</span>
            </div>
          </div>
        )
      },
    }),
    column.accessor((row) => systemsHeld(board, row).length, {
      id: 'has',
      header: t.has,
      sortFn: byNumber,
      meta: {
        label: t.has,
        help: {
          label: messages.reading.helpLabel,
          text: board.reading.some(isRead) ? messages.reading.helpOn : messages.reading.help,
        },
      },
      cell: ({ row }) => {
        const systems = systemsHeld(board, row.original)
        if (systems.length === 0) return <span className="ac-nothing">{t.nothing}</span>
        return (
          <span className="ac-pills">
            {systems.map((system) => (
              <span key={system.id} className="ac-pill is-has">
                <SystemIcon icon={system.icon} />
                {system.name}
              </span>
            ))}
          </span>
        )
      },
    }),
    column.accessor((row) => systemsIn(board, row, 'add').length, {
      id: 'add',
      header: t.add,
      sortFn: byNumber,
      meta: { label: t.add },
      cell: ({ row }) => tasks('add')(row.original),
    }),
    column.accessor((row) => systemsIn(board, row, 'remove').length, {
      id: 'remove',
      header: t.remove,
      sortFn: byNumber,
      meta: { label: t.remove },
      cell: ({ row }) => tasks('remove')(row.original),
    }),
  ])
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

const laneIds: Lane[] = ['todo', 'add', 'remove', 'all']

export function PeopleSection({
  board,
  filter,
  onFilter,
  onChanged,
}: {
  board: AccessBoard
  filter: PeopleFilter
  onFilter: (filter: PeopleFilter) => void
  onChanged: () => void
}) {
  const columns = useMemo(() => accessColumns(board, onChanged), [board, onChanged])
  const rows = filterPeople(board, filter)
  const lane = laneOf(board, filter)
  const counts = laneCounts(board, filter)
  const filtering = isFiltering(filter)
  const t = messages.filters
  return (
    <section className="ac-people" id={peopleSectionId} aria-labelledby="ac-people-title">
      <h2 className="e-visually-hidden" id="ac-people-title">
        {messages.table.title}
      </h2>
      <div className="ac-people-bar">
        <FilterTabs
          label={messages.lanes.label}
          tabs={laneIds.map((id) => ({ id, label: messages.lanes[id], count: counts[id] }))}
          value={lane}
          onChange={(next) => onFilter({ ...filter, lane: next })}
        />
        <FilterBar
          label={t.label}
          count={plural(rows.length, t.count)}
          filtering={filtering}
          onClear={() => onFilter({ ...noFilter, lane: filter.lane })}
        >
          <Select
            label={t.position}
            hideLabel
            size="sm"
            className="ac-filter"
            value={filter.positionId ?? ''}
            options={[{ value: '', label: t.allPositions }, ...staffedPositions(board)]}
            onChange={(positionId) => onFilter({ ...filter, positionId: positionId || null })}
          />
          <Select
            label={t.system}
            hideLabel
            size="sm"
            className="ac-filter"
            value={filter.systemId ?? ''}
            options={[
              { value: '', label: t.allSystems },
              ...board.systems.map((system) => ({ value: system.id, label: system.name })),
            ]}
            onChange={(systemId) => onFilter({ ...filter, systemId: systemId || null })}
          />
        </FilterBar>
      </div>
      <p className="e-visually-hidden" role="status">
        {filtering ? plural(rows.length, t.results) : ''}
      </p>
      <DataTable
        className="ac-table"
        columns={columns}
        rows={rows}
        rowId={(row) => row.id}
        pageSize={25}
        empty={<TableEmpty title={filtering ? t.noMatch : messages.lanes.empty[lane]} />}
      />
    </section>
  )
}

function SystemsPanel({ board, onChanged }: { board: AccessBoard; onChanged: () => void }) {
  return (
    <div className="ac-setup-panel">
      <NewSystemForm board={board} onSaved={onChanged} />
      {board.systems.length === 0 ? (
        <p className="e-muted">{messages.systems.empty}</p>
      ) : (
        <ul className="ac-systems">
          {systemSummaries(board).map((system) => (
            <li key={system.id}>
              <SystemIcon icon={system.icon} />
              <span className="ac-systems-name">{system.name}</span>
              <span className="e-muted">{plural(system.holders, messages.systems.people)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PackagesPanel({
  board,
  start,
  onChanged,
}: {
  board: AccessBoard
  start: SetupStart
  onChanged: () => void
}) {
  const positions = packagePositions(board)
  const [selected, setSelected] = useState(start.positionId ?? positions[0]?.id ?? '')
  const [editing, setEditing] = useState(Boolean(start.editing))
  const t = messages.packages
  if (positions.length === 0) return <p className="e-muted">{t.empty}</p>
  const items = board.packages.find((item) => item.positionId === selected)?.items ?? []
  const position = positions.find((item) => item.id === selected)
  const pick = (positionId: string) => {
    setSelected(positionId)
    setEditing(false)
  }
  return (
    <div className="ac-setup-panel">
      <Select
        label={t.pick}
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
        <div className="ac-package-empty">
          <p className="e-muted">{t.emptyPackage}</p>
          <Button onClick={() => setEditing(true)}>{t.build}</Button>
        </div>
      ) : (
        <>
          <ul className="ac-package">
            {items.map((item) => {
              const system = board.systems.find((entry) => entry.id === item.systemId)
              return (
                <li key={item.systemId}>
                  <SystemIcon icon={system?.icon ?? null} />
                  <span>{system?.name ?? item.systemId}</span>
                  {item.scope ? <small>{item.scope}</small> : null}
                </li>
              )
            })}
          </ul>
          <Button size="sm" className="ac-edit" onClick={() => setEditing(true)}>
            {t.edit}
          </Button>
        </>
      )}
    </div>
  )
}

export function SetupPanels({
  board,
  start,
  onChanged,
}: {
  board: AccessBoard
  start: SetupStart
  onChanged: () => void
}) {
  const [tab, setTab] = useState<SetupTab>(start.tab)
  const executor = useResource(loadExecutor)
  const service = executor.status === 'ready' && executor.data.mode !== 'off' ? executor.data : null
  const withPackage = board.packages.filter((item) => item.items.length > 0).length
  const t = messages.setup
  return (
    <>
      <FilterTabs
        label={t.tabs}
        tabs={[
          { id: 'systems', label: t.systems, count: board.systems.length },
          { id: 'packages', label: t.packages, count: withPackage },
          ...(service ? [{ id: 'executor' as const, label: t.executor, count: service.systems.length }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'executor' && service ? (
        <ExecutorPanel status={service} />
      ) : tab === 'systems' || tab === 'executor' ? (
        <SystemsPanel board={board} onChanged={onChanged} />
      ) : (
        <PackagesPanel board={board} start={tab === start.tab ? start : { tab }} onChanged={onChanged} />
      )}
    </>
  )
}

export const peopleSectionId = 'ac-people'

type Scrollable = { scrollIntoView(options: ScrollIntoViewOptions): void }

export function showPeople(
  lane: Lane,
  filter: PeopleFilter,
  onFilter: (filter: PeopleFilter) => void,
  find: (id: string) => Scrollable | null | undefined = (id) => globalThis.document?.getElementById(id),
) {
  onFilter({ ...filter, lane })
  find(peopleSectionId)?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  })
}

export function AccessBoardView({
  board,
  filter = noFilter,
  onFilter = () => undefined,
  onChanged,
  onSetup = () => undefined,
}: {
  board: AccessBoard
  filter?: PeopleFilter
  onFilter?: (filter: PeopleFilter) => void
  onChanged: () => void
  onSetup?: (start: SetupStart) => void
}) {
  const showLane = (lane: Lane) => showPeople(lane, filter, onFilter)
  return (
    <>
      <div className="ac-top">
        <TodoList board={board} onDone={onChanged} onLane={showLane} onSetup={onSetup} />
        <AccountReading board={board} />
      </div>
      {board.systems.length > 0 ? (
        <PeopleSection board={board} filter={filter} onFilter={onFilter} onChanged={onChanged} />
      ) : null}
    </>
  )
}

export function AccessPage() {
  const [filter, setFilter] = useState<PeopleFilter>(noFilter)
  const [setup, setSetup] = useState<SetupStart | null>(null)
  const [load, setLoad] = useState(() => loadBoard)
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadBoard(signal)), [])
  const board = resource.status === 'ready' ? resource.data : null
  return (
    <>
      <PageHeader
        title={messages.title}
        actions={
          <>
            {board && board.systems.length > 0 ? (
              <PeopleSearch query={filter.query} onQuery={(query) => setFilter({ ...filter, query })} />
            ) : null}
            {board ? (
              <Button onClick={() => setSetup({ tab: 'systems' })}>
                <GearSix aria-hidden="true" />
                {messages.setup.open}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="e-body ac">
        <ModelHead
          eyebrow={messages.eyebrow}
          title={messages.title}
          pending={resource.status === 'loading'}
          summary={
            board
              ? interpolate(messages.summary.line, {
                  todo: plural(todos(board).length, messages.summary.todo),
                  people: plural(board.people.length, messages.summary.people),
                })
              : undefined
          }
        />
        <ResourceView resource={resource} loading={messages.loading} shape="table" error={messages.failure}>
          {(loaded) => (
            <AccessBoardView
              board={loaded}
              filter={filter}
              onFilter={setFilter}
              onChanged={reload}
              onSetup={setSetup}
            />
          )}
        </ResourceView>
      </div>
      {board ? (
        <Dialog
          open={setup !== null}
          title={messages.setup.title}
          onClose={() => setSetup(null)}
          className="ac-setup"
        >
          {setup ? (
            <SetupPanels
              key={`${setup.tab}-${setup.positionId ?? ''}`}
              board={board}
              start={setup}
              onChanged={reload}
            />
          ) : null}
        </Dialog>
      ) : null}
    </>
  )
}
