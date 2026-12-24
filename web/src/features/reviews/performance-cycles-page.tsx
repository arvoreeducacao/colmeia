import { Plus, Target } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { CycleInput, ReviewModel } from '../../../../src/reviews/performance/model.js'
import { useResource } from '../../api/use-resource.js'
import { useViewScope } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FormSection } from '../../ui/form-section.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { PastReviewsLink } from '../past-reviews/parts.js'
import { localToday } from '../people/format.js'
import { CriteriaEditor, criteriaLimit, modelProblem } from './cycle-criteria.js'
import { ProposalSlot } from './performance-agent.js'
import {
  type Cycle,
  createCycle,
  cyclesBase,
  followsAllCycles,
  loadCycle,
  loadCycles,
  loadReviewsToSign,
  loadStarterModel,
  PerformanceRequestError,
  type ReviewToSign,
  updateCycle,
} from './performance-api.js'
import { performanceMessages } from './performance-messages.js'

const text = performanceMessages.cycles
const formText = performanceMessages.form

const groups = ['open', 'draft', 'closed'] as const
const groupDot: Record<Cycle['status'], Status> = { open: 'person', draft: 'idle', closed: 'ok' }

export function groupCycles(cycles: readonly Cycle[]) {
  return groups
    .map((status) => ({
      status,
      cycles: cycles
        .filter((cycle) => cycle.status === status)
        .sort((a, b) => b.periodStart.localeCompare(a.periodStart)),
    }))
    .filter((group) => group.cycles.length > 0)
}

function cyclesSummary(cycles: readonly Cycle[]): string {
  const open = cycles.filter((cycle) => cycle.status === 'open').length
  return interpolate(text.summary.line, {
    open: plural(open, text.summary.open),
    total: plural(cycles.length, text.summary.total),
  })
}

export function pendingByCycle(rows: readonly ReviewToSign[]): Map<string, { count: number; first: string }> {
  const pending = new Map<string, { count: number; first: string }>()
  for (const { cycleId, row } of rows) {
    const found = pending.get(cycleId)
    if (found) found.count += 1
    else pending.set(cycleId, { count: 1, first: row.id })
  }
  return pending
}

export function CycleList({
  cycles,
  leader = false,
  base = '/reviews/cycles',
  toSign,
}: {
  cycles: readonly Cycle[]
  leader?: boolean
  base?: string
  toSign?: ReadonlyMap<string, { count: number; first: string }>
}) {
  if (cycles.length === 0) {
    const empty = leader ? text.leaderEmpty : text.empty
    return <EmptyState icon={Target} title={empty.title} text={empty.text} />
  }
  return (
    <div className="pf-cycles">
      {groupCycles(cycles).map((group) => (
        <section key={group.status} aria-labelledby={`pf-group-${group.status}`}>
          <h2 className="pf-side-h" id={`pf-group-${group.status}`}>
            {text.groups[group.status]}
          </h2>
          <ul className="pf-cycle-list">
            {group.cycles.map((cycle) => {
              const pending = cycle.status === 'open' ? toSign?.get(cycle.id) : undefined
              return (
                <li key={cycle.id}>
                  <Link
                    className="pf-cycle"
                    to={pending ? `${base}/${cycle.id}?review=${pending.first}` : `${base}/${cycle.id}`}
                  >
                    <span className="pf-cycle-head">
                      <span className="pf-cycle-name">
                        <StatusDot status={groupDot[cycle.status]} />
                        <b>{cycle.name}</b>
                      </span>
                      {pending ? (
                        <span className="pf-cycle-pending">
                          <StatusDot status="warn" />
                          {plural(pending.count, text.toSign)}
                        </span>
                      ) : null}
                    </span>
                    <span className="e-num e-muted pf-cycle-period">
                      {interpolate(text.period, {
                        start: formatCalendarDate(cycle.periodStart, 'long'),
                        end: formatCalendarDate(cycle.periodEnd, 'long'),
                      })}
                    </span>
                    <span className="e-num e-muted pf-cycle-dates">
                      {interpolate(text.dates, {
                        sign: formatCalendarDate(cycle.signBy),
                        calibration: formatCalendarDate(cycle.calibrationOn),
                        conversations: formatCalendarDate(cycle.conversationsBy),
                      })}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function CyclesPage() {
  const session = useSession()
  const scope = useViewScope()
  const load = useCallback((signal: AbortSignal) => loadCycles(signal, scope), [scope])
  const resource = useResource(load)
  const peopleTeam = followsAllCycles(session)
  const loadToSign = useCallback(
    (signal: AbortSignal) => (scope === 'team' ? loadReviewsToSign(signal) : Promise.resolve([])),
    [scope],
  )
  const toSign = useResource(loadToSign)
  const pending = toSign.status === 'ready' ? pendingByCycle(toSign.data) : undefined
  const title = peopleTeam ? text.title : text.leaderTitle
  return (
    <>
      <PageHeader
        title={title}
        meta={<HelpTip label={title} text={peopleTeam ? text.help : text.leaderHelp} side="below" />}
        actions={
          <>
            <PastReviewsLink area={scope} />
            {peopleTeam ? (
              <ButtonLink to="/reviews/cycles/new">
                <Plus aria-hidden="true" />
                {text.newCycle}
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div className="e-body">
        <ModelHead
          eyebrow={peopleTeam ? text.eyebrow : text.leaderEyebrow}
          title={title}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? cyclesSummary(resource.data) : undefined}
        />
        {peopleTeam ? <ProposalSlot today={localToday()} /> : null}
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="rows"
          error={performanceMessages.failure}
        >
          {(cycles) => (
            <CycleList cycles={cycles} leader={!peopleTeam} base={cyclesBase(scope)} toSign={pending} />
          )}
        </ResourceView>
      </div>
    </>
  )
}

type FormState = {
  name: string
  periodStart: string | null
  periodEnd: string | null
  signBy: string | null
  calibrationOn: string | null
  conversationsBy: string | null
  minTenureDays: string
  selfReview: boolean
}

const dateFields = ['periodStart', 'periodEnd', 'signBy', 'calibrationOn', 'conversationsBy'] as const

export const emptyForm: FormState = {
  name: '',
  periodStart: null,
  periodEnd: null,
  signBy: null,
  calibrationOn: null,
  conversationsBy: null,
  minTenureDays: '90',
  selfReview: true,
}

export const formOf = (cycle: Cycle): FormState => ({
  name: cycle.name,
  periodStart: cycle.periodStart,
  periodEnd: cycle.periodEnd,
  signBy: cycle.signBy,
  calibrationOn: cycle.calibrationOn,
  conversationsBy: cycle.conversationsBy,
  minTenureDays: String(cycle.minTenureDays),
  selfReview: cycle.selfReview,
})

export function formProblem(form: FormState): string | null {
  if (form.name.trim() === '') return formText.problems.name
  if (dateFields.some((field) => !form[field])) return formText.problems.dates
  if ((form.periodStart ?? '') >= (form.periodEnd ?? '')) return formText.problems.period
  if (
    !(
      (form.signBy ?? '') <= (form.calibrationOn ?? '') &&
      (form.calibrationOn ?? '') <= (form.conversationsBy ?? '')
    )
  )
    return formText.problems.order
  const tenure = Number(form.minTenureDays)
  if (!Number.isInteger(tenure) || tenure < 0 || tenure > 365) return formText.problems.tenure
  return null
}

export function inputOf(form: FormState, model: ReviewModel): CycleInput {
  return {
    name: form.name.trim(),
    periodStart: form.periodStart ?? '',
    periodEnd: form.periodEnd ?? '',
    signBy: form.signBy ?? '',
    calibrationOn: form.calibrationOn ?? '',
    conversationsBy: form.conversationsBy ?? '',
    minTenureDays: Number(form.minTenureDays),
    selfReview: form.selfReview,
    model,
  }
}

function saveError(error: unknown): string {
  if (error instanceof PerformanceRequestError && error.code && error.code in formText.failure) {
    return formText.failure[error.code as keyof typeof formText.failure]
  }
  return formText.failure.generic
}

export function CycleForm({ cycle, model }: { cycle: Cycle | null; model: ReviewModel }) {
  const navigate = useNavigate()
  const [form, setForm] = useState<FormState>(() => (cycle ? formOf(cycle) : emptyForm))
  const [criteria, setCriteria] = useState<ReviewModel>(model)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameId = useId()
  const tenureId = useId()
  const selfId = useId()
  const problem = formProblem(form) ?? modelProblem(criteria)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }))
  const submit = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      const saved = cycle
        ? await updateCycle(cycle.id, inputOf(form, criteria))
        : await createCycle(inputOf(form, criteria))
      navigate(`/reviews/cycles/${saved.id}`)
    } catch (caught) {
      setError(saveError(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="pf-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <FormSection title={formText.name.label} text={formText.name.hint}>
        <label className="e-visually-hidden" htmlFor={nameId}>
          {formText.name.label}
        </label>
        <input
          id={nameId}
          className="pf-input"
          type="text"
          maxLength={80}
          value={form.name}
          placeholder={formText.name.placeholder}
          aria-description={formText.name.hint}
          onChange={(event) => set('name', event.target.value)}
        />
      </FormSection>
      <FormSection title={formText.dates} text={formText.datesHint}>
        <div className="pf-form-row">
          <DatePicker
            label={formText.periodStart}
            value={form.periodStart}
            onChange={(value) => set('periodStart', value)}
          />
          <DatePicker
            label={formText.periodEnd}
            value={form.periodEnd}
            onChange={(value) => set('periodEnd', value)}
          />
        </div>
        <div className="pf-form-row">
          <DatePicker
            label={formText.signBy}
            value={form.signBy}
            onChange={(value) => set('signBy', value)}
          />
          <DatePicker
            label={formText.calibrationOn}
            value={form.calibrationOn}
            onChange={(value) => set('calibrationOn', value)}
          />
          <DatePicker
            label={formText.conversationsBy}
            value={form.conversationsBy}
            onChange={(value) => set('conversationsBy', value)}
          />
        </div>
      </FormSection>
      <FormSection title={formText.people}>
        <div className="e-field pf-tenure">
          <label className="e-label" htmlFor={tenureId}>
            {formText.minTenure.label}
          </label>
          <input
            id={tenureId}
            className="pf-input"
            type="text"
            inputMode="numeric"
            value={form.minTenureDays}
            aria-describedby={`${tenureId}-hint`}
            onChange={(event) => set('minTenureDays', event.target.value.replace(/\D/g, '').slice(0, 3))}
          />
          <span className="e-field-hint" id={`${tenureId}-hint`}>
            {formText.minTenure.hint}
          </span>
        </div>
        <div className="e-field">
          <Checkbox
            checked={form.selfReview}
            aria-describedby={`${selfId}-hint`}
            onChange={(checked) => set('selfReview', checked)}
          >
            {formText.selfReview.label}
          </Checkbox>
          <span className="e-field-hint" id={`${selfId}-hint`}>
            {formText.selfReview.hint}
          </span>
        </div>
      </FormSection>
      <FormSection
        title={
          <>
            {formText.model}
            <HelpTip label={formText.model} text={formText.modelHelp} />
          </>
        }
        text={interpolate(formText.criteria.limits, { max: criteriaLimit.max })}
      >
        <CriteriaEditor model={criteria} onChange={setCriteria} />
      </FormSection>
      {(tried && problem) || error ? (
        <p className="e-field-error" role="alert">
          {error ?? problem}
        </p>
      ) : null}
      <div className="pf-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? formText.saving : cycle ? formText.save : formText.create}
        </Button>
        <ButtonLink to={cycle ? `/reviews/cycles/${cycle.id}` : '/reviews/cycles'}>
          {formText.back}
        </ButtonLink>
      </div>
    </form>
  )
}

export function CycleFormPage() {
  const { cycleId } = useParams()
  const session = useSession()
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!cycleId) return { cycle: null, model: await loadStarterModel(signal) }
      const cycle = await loadCycle(cycleId, session)(signal)
      return { cycle: cycle as Cycle, model: cycle.model }
    },
    [cycleId, session],
  )
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={cycleId ? formText.editTitle : formText.newTitle} />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={formText.loading}
          shape="sections"
          rows={4}
          error={performanceMessages.failure}
        >
          {(data) => <CycleForm cycle={data.cycle} model={data.model} />}
        </ResourceView>
      </div>
    </>
  )
}
