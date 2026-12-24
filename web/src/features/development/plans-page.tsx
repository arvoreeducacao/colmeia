import { Plus, X } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useViewScope, type ViewScope } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type Cycle,
  type CycleDetail,
  cyclesBase,
  loadCycle,
  loadCycles,
} from '../reviews/performance-api.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadPlans, type PlanSummary, plansBase } from './api.js'
import { developmentMessages } from './messages.js'
import { NewPlanDialog } from './new-plan.js'

const text = developmentMessages.list

export const states = ['stalled', 'to_approve', 'active', 'all'] as const

function plansSummary(plans: readonly PlanSummary[]): ReactNode {
  const stalled = plans.filter((plan) => plan.stalled !== null).length
  const total = plural(plans.length, text.summary.total)
  if (stalled === 0) return interpolate(text.summary.none, { total })
  return (
    <>
      <b>{plural(stalled, text.summary.stalled)}</b>, {total}.
    </>
  )
}
export type PlanState = (typeof states)[number]

export function inState(plan: PlanSummary, state: PlanState): boolean {
  if (state === 'stalled') return plan.stalled !== null
  if (state === 'to_approve') return plan.status === 'to_approve' || plan.status === 'drafting'
  if (state === 'active') return plan.status === 'active'
  return true
}

const order: Record<PlanSummary['status'], number> = { to_approve: 0, drafting: 1, active: 2, closed: 3 }

export function sortPlans(plans: readonly PlanSummary[]): PlanSummary[] {
  return [...plans].sort(
    (a, b) =>
      Number(b.stalled !== null) - Number(a.stalled !== null) ||
      order[a.status] - order[b.status] ||
      (a.nextDueOn ?? '9999').localeCompare(b.nextDueOn ?? '9999'),
  )
}

export function firstState(plans: readonly PlanSummary[]): PlanState {
  return states.find((state) => state !== 'all' && plans.some((plan) => inState(plan, state))) ?? 'all'
}

export const showing = (plan: PlanSummary, current: PlanState): PlanState =>
  inState(plan, current) ? current : inState(plan, 'to_approve') ? 'to_approve' : 'all'

export const dotOf = (plan: PlanSummary): Status =>
  plan.stalled
    ? 'risk'
    : plan.status === 'drafting'
      ? 'agent'
      : plan.status === 'to_approve'
        ? 'warn'
        : plan.status === 'active'
          ? 'ok'
          : 'idle'

function PlanLink({ plan }: { plan: PlanSummary }) {
  const scope = useViewScope()
  return (
    <Link className="dv-list-link" to={`${plansBase(scope)}/plans/${plan.id}`}>
      <b>{plan.person?.name}</b>
      <span className="e-muted">
        {[plan.person?.positionTitle, plan.person?.teamName].filter(Boolean).join(' · ')}
      </span>
    </Link>
  )
}

const column = dataColumns<PlanSummary>()

const planColumns = column.columns([
  column.accessor((plan) => plan.person?.name ?? '', {
    id: 'person',
    header: text.columns.person,
    sortFn: byText,
    meta: { label: text.columns.person },
    cell: ({ row }) => <PlanLink plan={row.original} />,
  }),
  column.accessor((plan) => plan.leader?.name ?? '', {
    id: 'leader',
    header: text.columns.leader,
    sortFn: byText,
    meta: { label: text.columns.leader },
  }),
  column.accessor((plan) => order[plan.status], {
    id: 'status',
    header: text.columns.status,
    sortFn: byNumber,
    meta: { label: text.columns.status },
    cell: ({ row }) =>
      row.original.status === 'drafting' && !row.original.stalled ? (
        <span className="dv-list-status dv-list-drafting">
          <AiMark state="working" />
          {text.drafting}
        </span>
      ) : (
        <span className="dv-list-status">
          <StatusDot status={dotOf(row.original)} />
          {row.original.stalled
            ? developmentMessages.stalled[row.original.stalled]
            : developmentMessages.status[row.original.status]}
        </span>
      ),
  }),
  column.accessor((plan) => (plan.actionsTotal ? plan.actionsDone / plan.actionsTotal : 0), {
    id: 'progress',
    header: text.columns.progress,
    sortFn: byNumber,
    meta: { label: text.columns.progress, numeric: true },
    cell: ({ row }) =>
      row.original.actionsTotal
        ? interpolate(text.progress, { done: row.original.actionsDone, total: row.original.actionsTotal })
        : '—',
  }),
  column.accessor((plan) => plan.nextDueOn ?? undefined, {
    id: 'next',
    header: text.columns.next,
    sortFn: byText,
    sortUndefined: 'last',
    meta: { label: text.columns.next, numeric: true },
    cell: ({ row }) => (row.original.nextDueOn ? formatCalendarDate(row.original.nextDueOn) : text.noDate),
  }),
])

export function openCycleOf(cycles: readonly Cycle[]): Cycle | null {
  return cycles.find((cycle) => cycle.status === 'open') ?? null
}

export function OpenCycleLine({ cycle, scope }: { cycle: CycleDetail; scope: ViewScope }) {
  const t = text.cycle
  return (
    <aside className="e-card dv-cycle" aria-label={t.label}>
      <p>
        <StatusDot status={cycle.counts.signed < cycle.counts.inCycle ? 'warn' : 'ok'} />
        <b>{cycle.name}</b>
        <span className="e-muted">
          {[
            interpolate(t.signed, { signed: cycle.counts.signed, total: cycle.counts.inCycle }),
            interpolate(t.signBy, { date: formatCalendarDate(cycle.signBy) }),
          ].join(' · ')}
        </span>
      </p>
      <ButtonLink size="sm" to={`${cyclesBase(scope)}/${cycle.id}`}>
        {t.open}
      </ButtonLink>
    </aside>
  )
}

function OpenCycle() {
  const session = useSession()
  const scope = useViewScope()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const cycle = openCycleOf(await loadCycles(signal, scope))
      return cycle ? loadCycle(cycle.id, session, scope)(signal) : null
    },
    [session, scope],
  )
  const resource = useResource(load)
  if (resource.status !== 'ready' || !resource.data) return null
  return <OpenCycleLine cycle={resource.data} scope={scope} />
}

export function PlansTable({
  plans,
  fresh = null,
  onCreate,
  next,
}: {
  plans: readonly PlanSummary[]
  fresh?: string | null
  onCreate?: () => void
  next?: ReactNode
}) {
  const created = fresh ? plans.find((plan) => plan.id === fresh) : undefined
  const [state, setState] = useState<PlanState>(() =>
    created ? showing(created, firstState(plans)) : firstState(plans),
  )
  useEffect(() => {
    if (created) setState((current) => showing(created, current))
  }, [created])
  const [query, setQuery] = useState('')
  const shown = useMemo(
    () => sortPlans(plans).filter((plan) => inState(plan, state) && matches(plan.person?.name ?? '', query)),
    [plans, state, query],
  )
  if (plans.length === 0)
    return (
      <section className="dv-list" aria-label={text.caption}>
        <DataTable
          columns={planColumns}
          rows={[]}
          rowId={(plan) => plan.id}
          empty={
            <TableEmpty
              title={text.empty.title}
              text={text.empty.text}
              action={
                onCreate ? (
                  <Button size="sm" onClick={onCreate}>
                    <Plus aria-hidden="true" />
                    {text.create.open}
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {next}
      </section>
    )
  const f = text.filters
  const filtering = query.trim() !== '' || state !== firstState(plans)
  return (
    <section className="dv-list" aria-label={text.caption}>
      <fieldset className="e-toolbar dv-list-toolbar">
        <legend className="e-visually-hidden">{f.label}</legend>
        <SearchField label={f.search} value={query} onChange={setQuery} />
        <FilterTabs
          label={f.state}
          value={state}
          onChange={setState}
          tabs={states.map((id) => ({
            id,
            label: f.states[id],
            count: plans.filter((plan) => inState(plan, id)).length,
          }))}
        />
        {filtering ? (
          <button
            type="button"
            className="e-toolbar-clear"
            onClick={() => {
              setQuery('')
              setState(firstState(plans))
            }}
          >
            <X aria-hidden="true" />
            {f.clear}
          </button>
        ) : null}
        <span className="e-toolbar-count e-num" role="status">
          {plural(shown.length, f.count)}
        </span>
      </fieldset>
      {shown.length === 0 ? (
        <p className="e-muted dv-list-none">{f.none}</p>
      ) : (
        <DataTable
          className="e-stack"
          columns={planColumns}
          rows={shown}
          rowId={(plan) => plan.id}
          rowClassName={(plan) => (plan.id === fresh ? 'e-enter e-fresh' : undefined)}
          pageSize={50}
        />
      )}
    </section>
  )
}

export function PlansPage() {
  const session = useSession()
  const scope = useViewScope()
  const [drafting, setDrafting] = useState(false)
  const { resource, reload } = useReloadable(
    () => (signal: AbortSignal) => loadPlans(signal, scope),
    drafting ? 10_000 : undefined,
  )
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    if (resource.status === 'ready') setDrafting(resource.data.some((plan) => plan.status === 'drafting'))
  }, [resource])
  const peopleTeam = session.roles.includes('people_team')
  const title = peopleTeam ? text.title : text.leaderTitle
  return (
    <>
      <PageHeader
        title={title}
        meta={<HelpTip label={title} text={peopleTeam ? text.help : text.leaderHelp} side="below" />}
        actions={
          <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" />
            {text.create.open}
          </Button>
        }
      />
      <div className="e-body">
        <ModelHead
          eyebrow={peopleTeam ? text.eyebrow : text.leaderEyebrow}
          title={title}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? plansSummary(resource.data) : undefined}
        />
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="table"
          filters
          columns={3}
          rows={4}
          error={developmentMessages.failure}
        >
          {(plans) => (
            <PlansTable plans={plans} fresh={fresh} onCreate={() => setOpen(true)} next={<OpenCycle />} />
          )}
        </ResourceView>
      </div>
      <NewPlanDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreated={(planId) => {
          setFresh(planId)
          setDrafting(true)
          reload()
        }}
      />
    </>
  )
}
