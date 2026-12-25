import { ArrowRight, CaretRight, Check, Minus, TrendUp } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Textarea } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { canFollowAdmissions, canRunAdmissions } from '../admission/access.js'
import { rejectStep, runStep, type StepView } from '../admission/api.js'
import { byAction, clock, localDate, stepNote, stepWhen } from '../admission/view.js'
import { tenure } from '../people/format.js'
import { useReloadable } from '../time/use-reloadable.js'
import { cancelPromotion, draftProposal, loadPromotion, type PromotionData } from './api.js'
import { CorrectProposal } from './correct-proposal.js'
import { messages } from './messages.js'
import { PayLock, PayPanel } from './pay-panel.js'
import {
  type Approver,
  approversOf,
  changeTitle,
  chipOf,
  type Decision,
  decisionOf,
  followingSteps,
  isClosed,
  movesOf,
  shortTitle,
  stageOf,
  stageText,
} from './view.js'

const text = messages.page

export type Viewer = { id: string; name: string; peopleTeam: boolean; payroll: boolean; follows: boolean }

export type PromotionActions = {
  draft: () => Promise<unknown>
  approve: (stepKey: string) => Promise<unknown>
  reject: (stepKey: string, reason: string) => Promise<unknown>
  complete: (stepKey: string) => Promise<unknown>
  retry: (stepKey: string) => Promise<unknown>
  cancel: () => Promise<unknown>
}

export const actionsOf = (requestId: string): PromotionActions => ({
  draft: () => draftProposal(requestId),
  approve: (stepKey) => runStep(requestId, stepKey, 'approve'),
  reject: (stepKey, reason) => rejectStep(requestId, stepKey, reason),
  complete: (stepKey) => runStep(requestId, stepKey, 'complete'),
  retry: (stepKey) => runStep(requestId, stepKey, 'retry'),
  cancel: () => cancelPromotion(requestId, messages.cancel.reason),
})

function Crumb({ follows, name, children }: { follows: boolean; name?: string; children?: ReactNode }) {
  return (
    <header className="e-top">
      <nav aria-label={text.crumb} className="adm-crumb">
        <Link className="adm-crumb-link" to={follows ? '/promotions' : '/me/team'}>
          {follows ? text.crumb : text.crumbTeam}
        </Link>
        {name ? (
          <>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{name}</span>
          </>
        ) : null}
      </nav>
      {children}
    </header>
  )
}

function CancelRequest({
  name,
  cancel,
  onChanged,
}: {
  name: string
  cancel: () => Promise<unknown>
  onChanged: () => void
}) {
  const t = messages.cancel
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const confirm = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await cancel()
      setOpen(false)
      onChanged()
    } catch {
      setProblem(t.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="e-top-actions">
      <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>
        {t.open}
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setProblem(null)
        }}
        title={interpolate(t.title, { name })}
        text={t.text}
        confirmLabel={busy ? t.confirming : t.confirm}
        cancelLabel={t.back}
        tone="danger"
        busy={busy}
        error={problem}
        onConfirm={() => void confirm()}
      />
    </div>
  )
}

function Message({
  who,
  when,
  mark,
  children,
}: {
  who: string
  when?: string
  mark: ReactNode
  children: ReactNode
}) {
  return (
    <li className="pr-message">
      <span className="pr-message-mark">{mark}</span>
      <div className="pr-message-body">
        <p className="pr-message-who">
          <b>{who}</b>
          {when ? <span>{when}</span> : null}
        </p>
        <p className="pr-message-text">{children}</p>
      </div>
    </li>
  )
}

function Conversation({ data }: { data: PromotionData }) {
  const t = messages.ask
  const { ask, adjustment } = data.details
  const stage = stageOf(data)
  const working = stage === 'planning' || stage === 'drafting'
  const by = ask.by?.name ?? t.someone
  return (
    <section className="pr-ask" aria-label={t.label}>
      <p className="pr-ask-head">
        <b>{t.label}</b>
        <span>{t.source[ask.source]}</span>
      </p>
      <ol className="pr-messages">
        <Message
          who={by}
          when={interpolate(t.at, {
            date: formatCalendarDate(localDate(ask.at)),
            time: clock(ask.at),
          })}
          mark={<Avatar name={by} personId={ask.by?.id} />}
        >
          {ask.text}
        </Message>
        {adjustment ? (
          <Message who={t.adjustment} mark={<ArrowRight aria-hidden="true" />}>
            {adjustment}
          </Message>
        ) : null}
        <Message who={t.ai} mark={<AiMark state={working ? 'working' : 'idle'} />}>
          <span aria-live="polite">{stageText(data)}</span>
        </Message>
      </ol>
    </section>
  )
}

function Change({ data, viewer, onChanged }: { data: PromotionData; viewer: Viewer; onChanged: () => void }) {
  const t = messages.change
  const { details, view } = data
  if (!details.to) return null
  const [main, ...rest] = movesOf(details)
  const pays = details.payChange && viewer.payroll
  return (
    <>
      <section className="pr-block" aria-label={t.label}>
        {main ? (
          <p className="pr-main-move">
            <span className="pr-old">
              <span className="e-visually-hidden">{t.before}</span>
              {main.from}
            </span>
            <ArrowRight aria-hidden="true" />
            <span className="pr-new">
              <span className="e-visually-hidden">{t.after}</span>
              {main.to}
            </span>
          </p>
        ) : details.payChange ? null : (
          <p className="pr-muted">{t.nothing}</p>
        )}
        {rest.length > 0 ? (
          <dl className="pr-moves">
            {rest.map((move) => (
              <div key={move.field}>
                <dt>{t.fields[move.field]}</dt>
                <dd>
                  <span className="pr-old">
                    <span className="e-visually-hidden">{t.before}</span>
                    {move.from}
                  </span>
                  <ArrowRight aria-hidden="true" />
                  <span>
                    <span className="e-visually-hidden">{t.after}</span>
                    {move.to}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {pays ? null : (
          <p className="pr-pay-line">
            {details.payChange ? (
              <>
                <PayLock />
                {messages.pay.changes}
              </>
            ) : (
              messages.pay.same
            )}
          </p>
        )}
        {details.canCorrect ? <CorrectProposal details={details} onSaved={onChanged} /> : null}
      </section>
      {pays && view.request.status !== 'cancelled' ? (
        <PayPanel
          requestId={details.requestId}
          step={byAction(view.steps, 'ask_pay')}
          effectiveDate={details.effectiveDate}
          onSaved={onChanged}
        />
      ) : null}
    </>
  )
}

function Why({ data }: { data: PromotionData }) {
  const t = messages.why
  const { summary, history, to } = data.details
  return (
    <section aria-labelledby="pr-why">
      <h2 className="pr-h" id="pr-why">
        {t.title}
      </h2>
      {to ? (
        <>
          {summary ? <p className="pr-why-text">{summary}</p> : null}
          {history.length > 0 ? (
            <ul className="pr-history">
              {history.map((line) => (
                <li key={`${line.date}-${line.text}`}>
                  <span>{line.text}</span>
                  <time dateTime={line.date}>{formatCalendarDate(line.date, 'long')}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pr-muted">{t.noHistory}</p>
          )}
        </>
      ) : (
        <p className="pr-muted">{t.pending}</p>
      )}
    </section>
  )
}

function StepAction({
  step,
  name,
  actions,
  onChanged,
}: {
  step: StepView
  name: string
  actions: PromotionActions
  onChanged: () => void
}) {
  const t = messages.after
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const command =
    step.status === 'failed' && step.canAct
      ? 'retry'
      : step.status === 'waiting' && step.owner !== 'agent' && step.canAct
        ? 'complete'
        : null
  if (!command) return null
  const run = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await actions[command](step.key)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const told = step.owner === 'leader' && !step.definition.action
  return (
    <span className="pr-step-action">
      <Button size="sm" disabled={busy} onClick={() => void run()}>
        {command === 'retry'
          ? messages.list.failure.retry
          : told
            ? interpolate(t.told, { name })
            : t.states.done}
      </Button>
      {failed ? (
        <span className="e-field-error" role="alert">
          {t.failed}
        </span>
      ) : null}
    </span>
  )
}

function After({
  data,
  actions,
  onChanged,
}: {
  data: PromotionData
  actions: PromotionActions
  onChanged: () => void
}) {
  const t = messages.after
  const steps = followingSteps(data.view.steps, data.details.payChange || !data.details.to)
  if (steps.length === 0) return null
  const stage = stageOf(data)
  const running = stage === 'approved' || stage === 'applied' || isClosed(stage)
  return (
    <section aria-labelledby="pr-after">
      <h2 className="pr-h" id="pr-after">
        <AiMark />
        {running ? t.running : t.title}
      </h2>
      <ol className="pr-steps">
        {steps.map(({ step, state }) => (
          <li key={step.key} className={`pr-step is-${state}`}>
            <span className="pr-step-dot" aria-hidden="true">
              {state === 'done' ? (
                <Check weight="bold" />
              ) : state === 'skipped' ? (
                <Minus weight="bold" />
              ) : null}
            </span>
            <span className="pr-step-text">
              <span>
                {step.definition.name}
                <span className="e-visually-hidden">, {t.states[state]}</span>
              </span>
              <small>
                {(state === 'skipped' ? stepNote(step) : stepWhen(step)) ?? step.definition.detail}
              </small>
              <StepAction
                step={step}
                name={data.details.person.name}
                actions={actions}
                onChanged={onChanged}
              />
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function ApproverChip({ approver }: { approver: Approver }) {
  const t = messages.footer
  return (
    <li className={`pr-approver is-${approver.state}`}>
      {approver.state === 'done' ? (
        <span className="pr-approver-check" aria-hidden="true">
          <Check weight="bold" />
        </span>
      ) : (
        <Avatar name={approver.name} personId={approver.id} size="sm" />
      )}
      {approver.you ? t.you : approver.name}
      <span className="e-visually-hidden">, {t.states[approver.state]}</span>
    </li>
  )
}

function Adjust({
  decision,
  onClose,
  send,
}: {
  decision: Decision & { stepKey: string }
  onClose: () => void
  send: (reason: string) => Promise<void>
}) {
  const t = messages.adjust
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const ids = useFieldIds({ label: t.reason, error: missing ? t.missing : undefined })
  const confirm = async () => {
    if (reason.trim().length < 3) {
      setMissing(true)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await send(reason.trim())
      onClose()
    } catch {
      setProblem(messages.footer.failed)
      setBusy(false)
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={t.title}
      text={decision.kind === 'leadership' ? t.leadership : t.people}
      confirmLabel={busy ? t.sending : t.send}
      cancelLabel={t.cancel}
      busy={busy}
      error={problem}
      onConfirm={() => void confirm()}
    >
      <div className="e-field">
        <FieldLabel ids={ids} label={t.reason} />
        <Textarea
          id={ids.controlId}
          rows={3}
          maxLength={2000}
          value={reason}
          placeholder={t.placeholder}
          aria-invalid={missing ? true : undefined}
          aria-describedby={ids.describedBy}
          onChange={(event) => {
            setReason(event.target.value)
            setMissing(false)
          }}
        />
        <FieldNotes ids={ids} error={missing ? t.missing : undefined} />
      </div>
    </AlertDialog>
  )
}

function Footer({
  data,
  viewer,
  actions,
  onChanged,
}: {
  data: PromotionData
  viewer: Viewer
  actions: PromotionActions
  onChanged: () => void
}) {
  const t = messages.footer
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const decision = decisionOf(data)
  const run = async () => {
    if (!decision) return
    setBusy(true)
    setFailed(false)
    try {
      await (decision.kind === 'draft' ? actions.draft() : actions.approve(decision.stepKey))
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const instead = decision?.kind === 'leadership' && decision.instead
  const label =
    decision?.kind === 'draft'
      ? busy
        ? t.drafting
        : t.draft
      : busy
        ? t.approving
        : instead
          ? interpolate(t.instead, { leader: data.details.leadership?.name ?? messages.ask.leadership })
          : t.approve
  return (
    <footer className="pr-foot">
      <ol className="pr-approvers" aria-label={t.label}>
        {approversOf(data, viewer).map((approver) => (
          <ApproverChip key={approver.key} approver={approver} />
        ))}
      </ol>
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      {decision ? (
        <div className="pr-foot-actions">
          {decision.kind === 'draft' ? null : (
            <Button disabled={busy} onClick={() => setAdjusting(true)}>
              {t.adjust}
            </Button>
          )}
          <Button variant={instead ? 'default' : 'primary'} disabled={busy} onClick={() => void run()}>
            {label}
          </Button>
        </div>
      ) : null}
      {adjusting && decision && decision.kind !== 'draft' ? (
        <Adjust
          decision={decision}
          onClose={() => setAdjusting(false)}
          send={async (reason) => {
            await actions.reject(decision.stepKey, reason)
            onChanged()
          }}
        />
      ) : null}
    </footer>
  )
}

export function PromotionView({
  data,
  viewer,
  today,
  onChanged,
  actions = actionsOf(data.view.request.id),
}: {
  data: PromotionData
  viewer: Viewer
  today: string
  onChanged: () => void
  actions?: PromotionActions
}) {
  const { details } = data
  const { person } = details
  const title = shortTitle(details)
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  const stage = stageOf(data)
  const chip = chipOf(data)
  const cancels =
    !isClosed(stage) && stage !== 'applied' && (viewer.peopleTeam || details.ask.by?.id === viewer.id)
  const place = [
    details.fromNames.team,
    person.startDate ? interpolate(text.house, { tenure: tenure(person.startDate, today) }) : null,
  ].filter(Boolean)
  return (
    <>
      <Crumb follows={viewer.follows} name={title}>
        <span className="pr-state">
          <span className="pr-chip">
            <StatusDot status={chip.status} />
            {chip.text}
          </span>
        </span>
        {cancels ? <CancelRequest name={person.name} cancel={actions.cancel} onChanged={onChanged} /> : null}
      </Crumb>
      <div className="pr">
        <Conversation data={data} />
        <div className="pr-proposal">
          <div className="pr-body">
            <div className="pr-who">
              <Avatar name={person.name} personId={person.id} size="lg" />
              <div>
                <h1 className="pr-title">{changeTitle(details)}</h1>
                {place.length > 0 ? <p className="pr-place">{place.join(', ')}</p> : null}
              </div>
            </div>
            <Change data={data} viewer={viewer} onChanged={onChanged} />
            <div className="pr-columns">
              <Why data={data} />
              <After data={data} actions={actions} onChanged={onChanged} />
            </div>
          </div>
          {isClosed(stage) ? null : (
            <Footer data={data} viewer={viewer} actions={actions} onChanged={onChanged} />
          )}
        </div>
      </div>
    </>
  )
}

const hidden = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 403)

export function PromotionPage() {
  const { requestId = '' } = useParams()
  return <PromotionLoader key={requestId} requestId={requestId} />
}

function PromotionLoader({ requestId }: { requestId: string }) {
  const session = useSession()
  const { resource, reload } = useReloadable(() => (signal) => loadPromotion(requestId, signal))
  const stage = resource.status === 'ready' ? stageOf(resource.data) : null
  const working = stage === 'planning' || stage === 'drafting'
  useEffect(() => {
    if (!working) return
    const timer = window.setInterval(reload, 5_000)
    return () => window.clearInterval(timer)
  }, [working, reload])
  const follows = canFollowAdmissions(session)
  if (resource.status === 'ready')
    return (
      <PromotionView
        data={resource.data}
        viewer={{
          id: session.person.id,
          name: session.person.name,
          peopleTeam: canRunAdmissions(session),
          payroll: session.roles.includes('payroll'),
          follows,
        }}
        today={localDate(new Date())}
        onChanged={reload}
      />
    )
  return (
    <>
      <Crumb follows={follows} />
      <div className="e-body">
        {resource.status === 'error' && hidden(resource.error) ? (
          <EmptyState
            icon={TrendUp}
            title={text.notFound.title}
            text={text.notFound.text}
            action={<ButtonLink to={follows ? '/promotions' : '/me/team'}>{text.notFound.back}</ButtonLink>}
          />
        ) : (
          <ResourceView resource={resource} loading={text.loading} shape="split" error={text.failure}>
            {() => null}
          </ResourceView>
        )}
      </div>
    </>
  )
}
