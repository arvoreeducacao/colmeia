import {
  CaretRight,
  ChatCircle,
  CheckCircle,
  CurrencyCircleDollar,
  Exam,
  FileText,
  Handshake,
  type Icon,
  MagnifyingGlass,
  PhoneCall,
  Play,
  Users,
  XCircle,
} from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Select } from '../../ui/select.js'
import { setupTestSample } from './api/client.js'
import type { OpeningSetup } from './api/schemas.js'
import { formatPay } from './format.js'
import { OpeningGuidance } from './guidance.js'
import { messages } from './messages.js'
import { Actor } from './opening-page.js'
import { AgentMark, ExampleDataTag, Loading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.setup

type Stage = OpeningSetup['stages'][number]
type Use = Stage['uses'][number]
type Approval = OpeningSetup['approvals'][number]

const useIcons: Record<Exclude<Use['kind'], 'note'>, Icon> = {
  profile: FileText,
  assessment: Exam,
  chat: ChatCircle,
  call: PhoneCall,
}

const approvalIcons: Record<Approval['kind'], Icon> = {
  reject_with_feedback: XCircle,
  internal_candidate: Users,
  pay_outside_range: CurrencyCircleDollar,
  offer: Handshake,
  other: CheckCircle,
}

export function changeValue(change: OpeningSetup['changes'][number]): string {
  return change.before === null ? change.after : `${change.before} → ${change.after}`
}

export function workplaceLine(workplace: OpeningSetup['profile']['workplace']): string {
  const place = [workplace.city, workplace.days].filter(Boolean).join(', ')
  return place ? `${text.workplace[workplace.mode]} · ${place}` : text.workplace[workplace.mode]
}

export function stagesSubtitle(setup: Pick<OpeningSetup, 'template' | 'draftChanges'>): string | null {
  const changes = setup.draftChanges ? plural(setup.draftChanges, text.withChanges) : null
  if (setup.template) {
    const base = interpolate(text.fromTemplate, { template: setup.template })
    return changes ? `${base}, ${changes}` : base
  }
  return changes
}

function Uses({ uses }: { uses: readonly Use[] }) {
  if (uses.length === 0) return <span className="e-muted">—</span>
  return (
    <ul className="rc-uses">
      {uses.map((use) => {
        if (use.kind === 'note') {
          return (
            <li key={`note-${use.label}`} className="rc-use-note">
              {use.label}
            </li>
          )
        }
        const UseIcon = useIcons[use.kind]
        return (
          <li key={`${use.kind}-${use.label}`} className="rc-use">
            <UseIcon aria-hidden="true" />
            <span>
              <span className="e-visually-hidden">{text.useKinds[use.kind]}: </span>
              {use.label}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function PassRule({
  stage,
  disabled,
  onChange,
}: {
  stage: Stage
  disabled: boolean
  onChange: (rule: string) => void
}) {
  const selectId = useId()
  const { current, options } = stage.passRule
  if (options.length < 2) return <span className="rc-rule">{current}</span>
  return (
    <Select
      id={selectId}
      label={interpolate(text.passRuleFor, { stage: stage.name })}
      hideLabel
      size="sm"
      className="rc-select"
      value={current}
      disabled={disabled}
      options={options.map((option) => ({ value: option, label: option }))}
      onChange={onChange}
    />
  )
}

function Stages({
  setup,
  busy,
  onPassRule,
}: {
  setup: OpeningSetup
  busy: boolean
  onPassRule: (stageId: string, rule: string) => void
}) {
  const titleId = useId()
  const subtitle = stagesSubtitle(setup)
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.stages}</h2>
        {subtitle ? <p className="rc-setup-sub">{subtitle}</p> : null}
      </header>
      <table className="e-tbl rc-setup-stages" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col">
              <span className="e-visually-hidden">{text.columns.order}</span>
            </th>
            <th scope="col">{text.columns.stage}</th>
            <th scope="col">{text.columns.actor}</th>
            <th scope="col">{text.columns.uses}</th>
            <th scope="col">{text.columns.passRule}</th>
          </tr>
        </thead>
        <tbody>
          {setup.stages.map((stage, index) => (
            <tr key={stage.id}>
              <td className="rc-setup-order">
                <span className="rc-setup-n">{index + 1}</span>
              </td>
              <td className="rc-setup-stage-cell" data-label={text.columns.stage}>
                <b className="rc-setup-stage-title">{stage.name}</b>
                {stage.detail ? <small className="rc-setup-stage-detail">{stage.detail}</small> : null}
              </td>
              <td data-label={text.columns.actor}>
                <Actor actor={stage.actor} />
              </td>
              <td data-label={text.columns.uses}>
                <Uses uses={stage.uses} />
              </td>
              <td data-label={text.columns.passRule}>
                <PassRule stage={stage} disabled={busy} onChange={(rule) => onPassRule(stage.id, rule)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Approvals({ approvals }: { approvals: readonly Approval[] }) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.approvals}</h2>
        <p className="rc-setup-sub">{text.approvalsSub}</p>
      </header>
      {approvals.length === 0 ? (
        <p className="e-muted">{text.noApprovals}</p>
      ) : (
        <ul className="rc-approvals">
          {approvals.map((approval) => {
            const ApprovalIcon = approvalIcons[approval.kind]
            return (
              <li key={approval.id} className="e-chip e-chip-line rc-approval">
                <ApprovalIcon aria-hidden="true" />
                {approval.label}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Profile({ profile }: { profile: OpeningSetup['profile'] }) {
  const titleId = useId()
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {text.profile}
      </h2>
      {profile.skills.length > 0 ? (
        <ul className="rc-skills">
          {profile.skills.map((skill) => (
            <li key={skill} className="e-chip">
              {skill}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="rc-kv">
        <div className="rc-kv-row">
          <dt>{text.pay}</dt>
          <dd>{profile.pay ? formatPay(profile.pay) : text.payOpen}</dd>
        </div>
        <div className="rc-kv-row">
          <dt>{text.where}</dt>
          <dd>{workplaceLine(profile.workplace)}</dd>
        </div>
      </dl>
    </section>
  )
}

function TestBox({ test, hasDraft }: { test: OpeningSetup['test']; hasDraft: boolean }) {
  const titleId = useId()
  if (!test) {
    if (!hasDraft) return null
    return (
      <section className="rc-box" aria-labelledby={titleId}>
        <h2 id={titleId} className="rc-box-title">
          {text.test.idleTitle}
        </h2>
        <p className="rc-box-note">{interpolate(text.test.idle, { count: setupTestSample })}</p>
      </section>
    )
  }
  const running = test.done < test.total
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {running ? <AgentMark /> : null}
        {running ? text.test.running : text.test.done}
      </h2>
      <div
        className="rc-meter"
        role="progressbar"
        aria-labelledby={titleId}
        aria-valuemin={0}
        aria-valuemax={test.total}
        aria-valuenow={test.done}
      >
        <i style={{ width: `${test.total > 0 ? Math.round((test.done / test.total) * 100) : 0}%` }} />
      </div>
      <p className="rc-box-note">{interpolate(text.test.progress, { done: test.done, total: test.total })}</p>
      <dl className="rc-kv rc-kv-strong">
        {test.results.map((result) => (
          <div key={result.label} className="rc-kv-row">
            <dt>{result.label}</dt>
            <dd className="e-num">
              {result.before === result.after ? result.after : `${result.before} → ${result.after}`}
            </dd>
          </div>
        ))}
        <div className="rc-kv-row">
          <dt>{text.test.flipped}</dt>
          <dd className="e-num">{test.flipped}</dd>
        </div>
      </dl>
    </section>
  )
}

function Changes({ changes }: { changes: OpeningSetup['changes'] }) {
  const titleId = useId()
  if (changes.length === 0) return null
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {text.changes}
      </h2>
      <dl className="rc-kv rc-kv-strong">
        {changes.map((change) => (
          <div key={change.label} className="rc-kv-row">
            <dt>{change.label}</dt>
            <dd className="e-num">{changeValue(change)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export type SetupOutcome = 'published' | 'tested'

export function SetupView({
  setup,
  busy = false,
  failed = false,
  outcome = null,
  initialConfirming = false,
  guidance = null,
  onPassRule,
  onTest,
  onPublish,
}: {
  setup: OpeningSetup
  busy?: boolean
  failed?: boolean
  outcome?: SetupOutcome | null
  initialConfirming?: boolean
  guidance?: ReactNode
  onPassRule: (stageId: string, rule: string) => void
  onTest: () => void
  onPublish: () => void
}) {
  const [confirming, setConfirming] = useState(initialConfirming)
  const changes = setup.draftChanges ?? 0
  const hasDraft = changes > 0

  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/openings">
            {messages.openings.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <Link className="rc-crumb-link" to={`/openings/${setup.openingId}`}>
            {setup.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{messages.opening.howItRuns}</span>
        </nav>
        <ExampleDataTag />
        <div className="e-top-actions">
          <span className="rc-draft-state">
            {hasDraft ? plural(changes, text.draftState) : text.published}
          </span>
          <Button disabled={!hasDraft || busy} onClick={onTest}>
            <Play aria-hidden="true" />
            {interpolate(text.testAction, { count: setupTestSample })}
          </Button>
          <Button variant="primary" disabled={!hasDraft || busy} onClick={() => setConfirming(true)}>
            {text.publish}
          </Button>
        </div>
      </header>
      <h1 className="e-visually-hidden">
        {messages.opening.howItRuns}: {setup.title}
      </h1>
      {confirming && hasDraft ? (
        <fieldset className="rc-confirm rc-confirm-bar">
          <legend className="rc-confirm-text">{plural(changes, text.confirmPublish)}</legend>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setConfirming(false)
              onPublish()
            }}
          >
            {messages.application.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setConfirming(false)}>
            {messages.application.cancel}
          </Button>
        </fieldset>
      ) : null}
      {failed ? (
        <p className="rc-error rc-error-bar" role="alert">
          {messages.actionFailed}
        </p>
      ) : null}
      <p className="rc-outcome-bar" role="status">
        {outcome ? text.outcome[outcome] : ''}
      </p>
      <div className="rc-setup">
        <div className="rc-setup-main">
          <Stages setup={setup} busy={busy} onPassRule={onPassRule} />
          <Approvals approvals={setup.approvals} />
          {guidance}
        </div>
        <aside className="rc-setup-side" aria-label={text.sideLabel}>
          <Profile profile={setup.profile} />
          <TestBox test={setup.test} hasDraft={hasDraft} />
          <Changes changes={setup.changes} />
        </aside>
      </div>
    </>
  )
}

function NotFoundSetup() {
  return (
    <div className="e-body">
      <EmptyState
        icon={MagnifyingGlass}
        title={messages.opening.notFound.title}
        text={messages.opening.notFound.text}
        action={<ButtonLink to="/openings">{messages.opening.backToOpenings}</ButtonLink>}
      />
    </div>
  )
}

export function SetupPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const load = useCallback(() => client.getOpeningSetup(openingId), [client, openingId])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [outcome, setOutcome] = useState<SetupOutcome | null>(null)
  const title = state.status === 'ready' ? `${messages.opening.howItRuns} · ${state.data.title}` : null

  useEffect(() => {
    if (title) document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') return <Loading shape="detail" />
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) return <NotFoundSetup />
    return <LoadError onRetry={reload} />
  }

  const run = (send: () => Promise<OpeningSetup>, done: SetupOutcome | null) => {
    setBusy(true)
    setFailed(false)
    setOutcome(null)
    send().then(
      (next) => {
        replace(next)
        setOutcome(done)
        setBusy(false)
      },
      () => {
        setFailed(true)
        setBusy(false)
      },
    )
  }

  return (
    <SetupView
      setup={state.data}
      busy={busy}
      failed={failed}
      outcome={outcome}
      guidance={<OpeningGuidance />}
      onPassRule={(stageId, rule) => run(() => client.setPassRule(openingId, stageId, rule), null)}
      onTest={() => run(() => client.testOpeningSetup(openingId, setupTestSample), 'tested')}
      onPublish={() => run(() => client.publishOpeningSetup(openingId), 'published')}
    />
  )
}
