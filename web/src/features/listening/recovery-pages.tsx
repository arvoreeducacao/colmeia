import { CaretRight, Check, LockKey, ShieldWarning, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js'
import { Checkbox } from '../../ui/checkbox.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { ListeningRequestError, loadRecipients } from './api.js'
import { declineRecoveryRequest, loadRecovery, type Recovery } from './e2e-api.js'
import { listeningMessages } from './messages.js'
import { newRecoveryCode, registerRecoveryCode, returnAccess, WrongRecoveryCodeError } from './vault.js'
import { dayOf, hourOf } from './view.js'

const text = listeningMessages.recovery
const setup = listeningMessages.recoverySetup

export const RECOVERY_CODE_LENGTH = 32

export const compactCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .slice(0, RECOVERY_CODE_LENGTH)

export const codeGroups = (code: string) =>
  code.split('-').map((group, index) => ({ id: `group-${index}`, group }))

export const groupCode = (value: string) => compactCode(value).replace(/(.{4})(?=.)/g, '$1-')

function RecoveryTop({ title }: { title: string }) {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <header className="e-top">
      <nav aria-label={text.crumb} className="ls-crumb">
        <Link className="ls-crumb-link" to="/listening">
          {text.crumb}
        </Link>
        <CaretRight aria-hidden="true" />
        <h1 aria-current="page">{title}</h1>
      </nav>
    </header>
  )
}

type Request = Recovery['requests'][number]

type CardState =
  | { kind: 'idle' }
  | { kind: 'busy'; action: 'give' | 'decline' }
  | { kind: 'problem'; problem: 'codeEmpty' | 'codeInvalid' | 'codeWrong' | 'failed' | 'declineFailed' }

export function RequestCardView({
  request,
  code,
  onCode,
  state,
  onGive,
  onDecline,
}: {
  request: Request
  code: string
  onCode: (value: string) => void
  state: CardState
  onGive: () => void
  onDecline: () => void
}) {
  const name = request.person?.name ?? text.unknownPerson
  const fieldError =
    state.kind === 'problem' && state.problem !== 'failed' && state.problem !== 'declineFailed'
      ? text.card[state.problem]
      : null
  const formError =
    state.kind === 'problem' && (state.problem === 'failed' || state.problem === 'declineFailed')
      ? text.card[state.problem]
      : null
  const ids = useFieldIds({ label: text.card.codeLabel, hint: text.card.codeHint, error: fieldError })
  const busy = state.kind === 'busy'
  const asked = new Date(request.createdAt)
  return (
    <Card className="vt-card">
      <CardHeader>
        <CardTitle>{interpolate(text.card.title, { name })}</CardTitle>
        <CardDescription>
          {interpolate(text.card.requested, {
            date: formatCalendarDate(dayOf(request.createdAt)),
            time: hourOf(asked.toISOString()),
          })}
          {request.device ? ` ${interpolate(text.card.device, { device: request.device })}` : ''}
          <br />
          {interpolate(text.card.fingerprint, { fingerprint: request.fingerprint })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="vt-form"
          noValidate
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            onGive()
          }}
        >
          <div className="vt-field">
            <FieldLabel ids={ids} label={text.card.codeLabel} />
            <Input
              id={ids.controlId}
              className="vt-code"
              value={groupCode(code)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              aria-describedby={ids.describedBy}
              aria-invalid={fieldError ? true : undefined}
              onChange={(event) => onCode(event.target.value)}
            />
            <FieldNotes ids={ids} hint={text.card.codeHint} error={fieldError} />
          </div>
          <p className="vt-notice">
            <ShieldWarning className="vt-notice-risk" aria-hidden="true" />
            <span>{text.card.riskNote}</span>
          </p>
          <p className="vt-confirm-with">{interpolate(text.card.confirmWith, { name })}</p>
          {formError ? (
            <p className="e-field-error" role="alert">
              {formError}
            </p>
          ) : null}
          <div className="vt-actions">
            <Button type="button" disabled={busy} onClick={onDecline}>
              {state.kind === 'busy' && state.action === 'decline' ? text.card.declining : text.card.decline}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {state.kind === 'busy' && state.action === 'give' ? text.card.giving : text.card.giveBack}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function RequestCard({
  request,
  recipientNames,
  onResolved,
}: {
  request: Request
  recipientNames: string[] | null
  onResolved: (message: string) => void
}) {
  const [code, setCode] = useState('')
  const [state, setState] = useState<CardState>({ kind: 'idle' })
  const [confirming, setConfirming] = useState(false)
  const name = request.person?.name ?? text.unknownPerson

  const attempt = () => {
    const compact = compactCode(code)
    if (compact.length === 0) return setState({ kind: 'problem', problem: 'codeEmpty' })
    if (compact.length !== RECOVERY_CODE_LENGTH) return setState({ kind: 'problem', problem: 'codeInvalid' })
    setState({ kind: 'idle' })
    setConfirming(true)
  }

  const give = async () => {
    setState({ kind: 'busy', action: 'give' })
    try {
      await returnAccess(request.id, compactCode(code))
      setCode('')
      setConfirming(false)
      onResolved(interpolate(text.done, { name }))
    } catch (error) {
      setConfirming(false)
      setState({
        kind: 'problem',
        problem: error instanceof WrongRecoveryCodeError ? 'codeWrong' : 'failed',
      })
    }
  }

  const decline = async () => {
    setState({ kind: 'busy', action: 'decline' })
    try {
      await declineRecoveryRequest(request.id)
      setCode('')
      onResolved(interpolate(text.declined, { name }))
    } catch {
      setState({ kind: 'problem', problem: 'declineFailed' })
    }
  }

  return (
    <>
      <RequestCardView
        request={request}
        code={code}
        onCode={(value) => {
          setCode(value)
          if (state.kind === 'problem') setState({ kind: 'idle' })
        }}
        state={state}
        onGive={attempt}
        onDecline={() => void decline()}
      />
      <AlertDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={interpolate(text.dialog.title, { name })}
        text={
          recipientNames && recipientNames.length > 0
            ? `${interpolate(text.dialog.text, { name })} ${interpolate(text.dialog.textNamed, { names: recipientNames.join(', ') })}`
            : interpolate(text.dialog.text, { name })
        }
        confirmLabel={text.dialog.confirm}
        cancelLabel={text.dialog.cancel}
        busy={state.kind === 'busy'}
        onConfirm={() => void give()}
      />
    </>
  )
}

const isForbidden = (resource: { status: string; error?: unknown }) =>
  resource.status === 'error' &&
  resource.error instanceof ListeningRequestError &&
  resource.error.status === 403

const loadRecoveryPage = async (signal: AbortSignal) => {
  const [recovery, recipients] = await Promise.all([loadRecovery(), loadRecipients(signal).catch(() => null)])
  const names = recipients ? recipients.recipients.flatMap((person) => (person ? [person.name] : [])) : null
  return { recovery, names }
}

export function RecoveryPage() {
  const { resource, reload } = useReloadable(() => loadRecoveryPage)
  const [done, setDone] = useState<string | null>(null)
  const forbidden = isForbidden(resource)
  return (
    <>
      <RecoveryTop title={text.title} />
      <div className="e-body ls-body">
        {forbidden ? (
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        ) : (
          <ResourceView resource={resource} loading={text.loading} shape="form" rows={2} error={text.failure}>
            {({ recovery, names }) => (
              <div className="vt-stack">
                {done ? (
                  <p className="vt-done e-fresh" role="status">
                    <Check aria-hidden="true" />
                    {done}
                  </p>
                ) : null}
                {!recovery.isHolder ? (
                  <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
                ) : !recovery.key ? (
                  <EmptyState
                    icon={WarningCircle}
                    title={text.noKey.title}
                    text={text.noKey.text}
                    action={
                      <ButtonLink variant="primary" to="/listening/recovery/setup">
                        {text.noKey.action}
                      </ButtonLink>
                    }
                  />
                ) : recovery.requests.length === 0 ? (
                  done ? null : (
                    <EmptyState icon={Check} title={text.none.title} text={text.none.text} />
                  )
                ) : (
                  recovery.requests.map((request) => (
                    <RequestCard
                      key={request.id}
                      request={request}
                      recipientNames={names}
                      onResolved={(message) => {
                        setDone(message)
                        reload()
                      }}
                    />
                  ))
                )}
              </div>
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}

const saveAsFile = (code: string) => {
  const blob = new Blob([`${setup.file.title}\n\n${code}\n\n${setup.file.note}\n`], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'listening-recovery-code.txt'
  link.click()
  URL.revokeObjectURL(url)
}

export function RecoverySetupView({
  code,
  replaces,
  confirmed,
  onConfirmed,
  problem,
  busy,
  copied,
  onCopy,
  onDownload,
  onFinish,
}: {
  code: string
  replaces: boolean
  confirmed: boolean
  onConfirmed: (value: boolean) => void
  problem: 'unchecked' | 'failed' | null
  busy: boolean
  copied: boolean
  onCopy: () => void
  onDownload: () => void
  onFinish: () => void
}) {
  const ids = useFieldIds({
    error: problem === 'unchecked' ? setup.unchecked : problem === 'failed' ? setup.failed : null,
  })
  return (
    <Card className="vt-card">
      <CardHeader>
        <CardTitle>{setup.title}</CardTitle>
        <CardDescription>{setup.lead}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="vt-code-box">
          <span className="e-label" id={`${ids.controlId}-code`}>
            {setup.codeLabel}
          </span>
          <output className="vt-code-text" aria-labelledby={`${ids.controlId}-code`}>
            {codeGroups(code).map((item) => (
              <span key={item.id}>{item.group}</span>
            ))}
          </output>
          <div className="vt-actions">
            <Button size="sm" onClick={onDownload}>
              {setup.download}
            </Button>
            <Button size="sm" onClick={onCopy}>
              {copied ? setup.copied : setup.copy}
            </Button>
          </div>
        </div>
        {replaces ? <p className="vt-muted">{setup.replaces}</p> : null}
        <div className="vt-field">
          <Checkbox checked={confirmed} onChange={onConfirmed} aria-describedby={ids.describedBy}>
            {setup.confirm}
          </Checkbox>
          <FieldNotes
            ids={ids}
            error={problem === 'unchecked' ? setup.unchecked : problem === 'failed' ? setup.failed : null}
          />
        </div>
        <div className="vt-actions">
          <Button variant="primary" disabled={busy} onClick={onFinish}>
            {busy ? setup.finishing : setup.finish}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function RecoverySetupScreen({ recovery }: { recovery: Recovery }) {
  const [code] = useState(() => groupCode(newRecoveryCode()))
  const [confirmed, setConfirmed] = useState(false)
  const [problem, setProblem] = useState<'unchecked' | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [finished, setFinished] = useState(false)
  const finish = async () => {
    if (!confirmed) return setProblem('unchecked')
    setBusy(true)
    setProblem(null)
    try {
      await registerRecoveryCode(code)
      setFinished(true)
    } catch {
      setProblem('failed')
    } finally {
      setBusy(false)
    }
  }
  if (finished)
    return (
      <EmptyState
        icon={Check}
        title={setup.done.title}
        text={setup.done.text}
        action={<ButtonLink to="/listening">{setup.done.back}</ButtonLink>}
      />
    )
  return (
    <RecoverySetupView
      code={code}
      replaces={recovery.key !== null}
      confirmed={confirmed}
      onConfirmed={(value) => {
        setConfirmed(value)
        if (value) setProblem(null)
      }}
      problem={problem}
      busy={busy}
      copied={copied}
      onCopy={() => {
        navigator.clipboard.writeText(code).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }}
      onDownload={() => saveAsFile(code)}
      onFinish={() => void finish()}
    />
  )
}

const loadSetup = (_signal: AbortSignal) => loadRecovery()

export function RecoverySetupPage() {
  const load = useCallback(loadSetup, [])
  const resource = useResource(load)
  const forbidden = isForbidden(resource)
  return (
    <>
      <RecoveryTop title={setup.title} />
      <div className="e-body ls-body">
        {forbidden ? (
          <EmptyState icon={LockKey} title={setup.forbidden.title} text={setup.forbidden.text} />
        ) : (
          <ResourceView
            resource={resource}
            loading={setup.loading}
            shape="form"
            rows={2}
            error={text.failure}
          >
            {(recovery) =>
              recovery.isHolder ? (
                <div className="vt-stack">
                  <RecoverySetupScreen recovery={recovery} />
                </div>
              ) : (
                <EmptyState icon={LockKey} title={setup.forbidden.title} text={setup.forbidden.text} />
              )
            }
          </ResourceView>
        )}
      </div>
    </>
  )
}
