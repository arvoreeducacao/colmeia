import { EyeSlash, Info, Key, LockKey, LockKeyOpen, ShieldWarning } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { UnlockError } from '../../../../src/e2e/index.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { StatusDot } from '../../ui/status-dot.js'
import { Steps } from '../../ui/steps.js'
import type { PersonBrief } from './api.js'
import { type ChannelFingerprint, channelFingerprint } from './audio.js'
import { cancelRecoveryRequest, type KeyStatus } from './e2e-api.js'
import { listeningMessages } from './messages.js'
import {
  createPasskeyFailure,
  deviceLabel,
  PasskeyCancelledError,
  PasskeyUnavailableError,
  passkeysAvailable,
} from './passkey.js'
import {
  askForRecovery,
  type DevicePasskey,
  KeyMismatchError,
  type NewKey,
  prepareKeyWithPhrase,
  prepareKeyWithPin,
  registerDevicePasskey,
  registerNewKey,
  syncVault,
  unlockKey,
  unlockWayOf,
} from './vault.js'
import { lockSession, useVaultSession, type VaultSession } from './vault-session.js'
import { dayOf, hourOf } from './view.js'

const text = listeningMessages.vault

export const PIN_LENGTH = 6

export const digitsOnly = (value: string) => value.replace(/\D/g, '').slice(0, PIN_LENGTH)

function SecretField({
  label,
  value,
  onChange,
  error,
  hint,
  pin = false,
  autoFocus = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string | null
  hint?: string
  pin?: boolean
  autoFocus?: boolean
}) {
  const ids = useFieldIds({ label, hint, error })
  return (
    <div className="vt-field">
      <FieldLabel ids={ids} label={label} />
      <Input
        id={ids.controlId}
        type="password"
        className={pin ? 'vt-pin' : undefined}
        value={value}
        autoComplete="off"
        autoFocus={autoFocus}
        inputMode={pin ? 'numeric' : 'text'}
        maxLength={pin ? PIN_LENGTH : 200}
        aria-describedby={ids.describedBy}
        aria-invalid={error ? true : undefined}
        spellCheck={false}
        onChange={(event) => onChange(pin ? digitsOnly(event.target.value) : event.target.value)}
      />
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

function Notice({ children, risk = false }: { children: ReactNode; risk?: boolean }) {
  return (
    <p className="vt-notice">
      {risk ? <ShieldWarning className="vt-notice-risk" aria-hidden="true" /> : <Info aria-hidden="true" />}
      <span>{children}</span>
    </p>
  )
}

export function ChannelFingerprintLine({ channel }: { channel: ChannelFingerprint | null }) {
  if (!channel) return null
  if (channel.kind === 'mismatch')
    return (
      <p className="vt-fingerprint vt-fingerprint-risk" role="alert">
        <ShieldWarning aria-hidden="true" />
        <span>{text.bar.channelMismatch}</span>
      </p>
    )
  return (
    <p className="vt-fingerprint">
      <span>{text.bar.channelFingerprint}</span>
      <code>{channel.fingerprint}</code>
    </p>
  )
}

export function UnlockedBar({
  session,
  showChannel = false,
}: {
  session: VaultSession
  showChannel?: boolean
}) {
  const [shared, setShared] = useState(0)
  const [channel, setChannel] = useState<ChannelFingerprint | null>(null)
  useEffect(() => {
    let current = true
    syncVault(session)
      .then(
        (count) => {
          if (current) setShared(count)
        },
        () => undefined,
      )
      .then(() => (showChannel ? channelFingerprint(session) : null))
      .then(
        (found) => {
          if (current) setChannel(found)
        },
        () => undefined,
      )
    return () => {
      current = false
    }
  }, [session, showChannel])
  return (
    <>
      <div className="vt-bar" role="status">
        <span className="vt-bar-state">
          <StatusDot status="ok" />
          <span>{text.bar.unlocked}</span>
          {shared > 0 ? <small>{plural(shared, text.unlock.shared)}</small> : null}
        </span>
        <Button size="sm" onClick={lockSession}>
          <LockKey aria-hidden="true" />
          {text.bar.lockNow}
        </Button>
      </div>
      <ChannelFingerprintLine channel={channel} />
    </>
  )
}

export type UnlockProblem = 'wrong' | 'empty' | 'cancelled' | 'unavailable' | 'mismatch' | 'failed'

export function unlockProblemOf(error: unknown): UnlockProblem {
  if (error instanceof KeyMismatchError) return 'mismatch'
  if (error instanceof UnlockError) return 'wrong'
  if (error instanceof PasskeyCancelledError) return 'cancelled'
  if (error instanceof PasskeyUnavailableError) return 'unavailable'
  return 'failed'
}

export function UnlockCardView({
  way,
  secret,
  onSecret,
  busy,
  problem,
  onSubmit,
  onForgot,
}: {
  way: 'pin' | 'phrase'
  secret: string
  onSecret: (value: string) => void
  busy: boolean
  problem: UnlockProblem | null
  onSubmit: () => void
  onForgot: () => void
}) {
  const fieldError =
    problem === 'wrong'
      ? way === 'pin'
        ? text.unlock.wrongPin
        : text.unlock.wrongPhrase
      : problem === 'empty'
        ? way === 'pin'
          ? text.unlock.empty
          : text.unlock.emptyPhrase
        : null
  const formError =
    problem === 'cancelled' || problem === 'unavailable' || problem === 'failed' ? text.unlock[problem] : null
  return (
    <Card className="vt-card vt-strip">
      <CardContent>
        {problem === 'mismatch' ? (
          <div className="vt-alert" role="alert">
            <ShieldWarning aria-hidden="true" />
            <span>
              <b>{text.unlock.mismatchTitle}</b>
              {text.unlock.mismatchText}
            </span>
          </div>
        ) : null}
        <div className="vt-strip-row">
          <div className="vt-strip-head">
            <LockKey className="vt-mark" aria-hidden="true" />
            <div>
              <CardTitle>{text.unlock.title}</CardTitle>
              <CardDescription>{way === 'pin' ? text.unlock.lead : text.unlock.phraseLead}</CardDescription>
              <button type="button" className="vt-link vt-strip-link" onClick={onForgot}>
                {text.unlock.forgot}
              </button>
            </div>
          </div>
          <form
            className="vt-inline"
            noValidate
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              if (!busy) onSubmit()
            }}
          >
            <SecretField
              label={way === 'pin' ? text.unlock.pinLabel : text.unlock.phraseLabel}
              value={secret}
              onChange={onSecret}
              error={fieldError}
              pin={way === 'pin'}
              autoFocus
            />
            <Button type="submit" variant="primary">
              {busy ? text.unlock.busy : text.unlock.submit}
            </Button>
          </form>
        </div>
        {formError ? (
          <p className="e-field-error" role="alert">
            {formError}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function UnlockCard({ status, onForgot }: { status: KeyStatus; onForgot: () => void }) {
  const way = unlockWayOf(status) ?? 'pin'
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<UnlockProblem | null>(null)
  const submit = async () => {
    if (!secret.trim()) {
      setProblem('empty')
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await unlockKey(status, way === 'pin' ? { pin: secret } : { phrase: secret })
      setSecret('')
    } catch (error) {
      setProblem(unlockProblemOf(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <UnlockCardView
      way={way}
      secret={secret}
      onSecret={(value) => {
        setSecret(value)
        if (problem === 'empty' || problem === 'wrong') setProblem(null)
      }}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
      onForgot={onForgot}
    />
  )
}

type SetupPhase = 'device' | 'pin' | 'unsupported' | 'phrase'

export type SetupProblem =
  | 'cancelled'
  | 'failed'
  | 'pinShort'
  | 'pinMismatch'
  | 'phraseShort'
  | 'phraseMismatch'
  | 'deviceFailed'
  | null

export const holderNoticeOf = (holder: PersonBrief | null, ready: boolean) => {
  if (!holder) return text.setup.noHolderNotice
  return interpolate(ready ? text.setup.holderNotice : text.setup.holderPendingNotice, { name: holder.name })
}

export const holderAsideOf = (holder: PersonBrief | null, ready: boolean) => {
  if (!holder) return text.setup.asideNoHolder
  return interpolate(ready ? text.setup.asideHolder : text.setup.asideHolderPending, { name: holder.name })
}

function SetupAside({ holder, ready }: { holder: PersonBrief | null; ready: boolean }) {
  return (
    <aside className="vt-aside" aria-labelledby="vt-aside-title">
      <h3 id="vt-aside-title" className="vt-aside-title">
        {text.setup.asideTitle}
      </h3>
      <ul className="vt-aside-list">
        <li>
          <LockKey aria-hidden="true" />
          <span>{text.setup.asideOnlyYou}</span>
        </li>
        <li>
          <EyeSlash aria-hidden="true" />
          <span>{text.setup.asideNobody}</span>
        </li>
        <li>
          <Key aria-hidden="true" />
          <span>{holderAsideOf(holder, ready)}</span>
        </li>
      </ul>
    </aside>
  )
}

export function KeySetupCard({
  purpose,
  holder,
  recoveryReady = true,
  person,
  onDone,
  onBack,
}: {
  purpose: 'create' | 'recover'
  holder: PersonBrief | null
  recoveryReady?: boolean
  person: { id: string; name: string }
  onDone: () => void
  onBack?: () => void
}) {
  const [phase, setPhase] = useState<SetupPhase>(passkeysAvailable() ? 'device' : 'unsupported')
  const [passkey, setPasskey] = useState<DevicePasskey | null>(null)
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<SetupProblem>(null)
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null)
  const recover = purpose === 'recover'
  const device = deviceLabel(globalThis.navigator?.userAgent ?? '')

  const registerDevice = async () => {
    setBusy(true)
    setProblem(null)
    try {
      setPasskey(await registerDevicePasskey(person))
      setPhase('pin')
    } catch (error) {
      if (error instanceof PasskeyUnavailableError) setPhase('unsupported')
      else setProblem(createPasskeyFailure(error))
    } finally {
      setBusy(false)
    }
  }

  const finish = async (prepare: () => Promise<NewKey>) => {
    setBusy(true)
    setProblem(null)
    try {
      const key = await prepare()
      if (recover) await askForRecovery(key, device)
      else await registerNewKey(key)
      setFirst('')
      setSecond('')
      onDone()
    } catch {
      setProblem('failed')
    } finally {
      setBusy(false)
    }
  }

  const submitPin = () => {
    if (first.length !== PIN_LENGTH) return setProblem('pinShort')
    if (first !== second) return setProblem('pinMismatch')
    if (passkey) void finish(() => prepareKeyWithPin(passkey, first))
  }

  const submitPhrase = () => {
    const words = first.trim().split(/\s+/).filter(Boolean).length
    if (words < 5 && Array.from(first.trim()).length < 24) return setProblem('phraseShort')
    if (first.trim().toLowerCase() !== second.trim().toLowerCase()) return setProblem('phraseMismatch')
    void finish(() => prepareKeyWithPhrase(first))
  }

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(globalThis.location.href)
      setCopied('done')
    } catch {
      setCopied('failed')
    }
  }

  const title = recover ? text.recover.title : text.setup.title
  const lead = recover
    ? holder
      ? interpolate(text.recover.lead, { name: holder.name })
      : text.recover.leadNoName
    : text.setup.lead
  const submitLabel =
    recover && holder ? interpolate(text.recover.submit, { name: holder.name }) : text.setup.create
  const busyLabel = recover ? text.recover.submitting : text.setup.creating
  const problemText = problem
    ? problem === 'failed'
      ? recover
        ? text.recover.failed
        : text.setup.failed
      : problem === 'cancelled'
        ? text.setup.deviceCancelled
        : problem === 'deviceFailed'
          ? text.setup.deviceFailed
          : text.setup[problem]
    : null

  if (recover && !holder)
    return (
      <Card className="vt-card">
        <CardHeader>
          <CardTitle>{text.recover.title}</CardTitle>
          <CardDescription>{text.recover.leadNoName}</CardDescription>
        </CardHeader>
        {onBack ? (
          <CardContent>
            <div className="vt-actions">
              <Button onClick={onBack}>{text.recover.back}</Button>
            </div>
          </CardContent>
        ) : null}
      </Card>
    )

  if (phase === 'unsupported')
    return (
      <Card className="vt-card">
        <CardHeader>
          <CardTitle>{text.setup.unsupportedTitle}</CardTitle>
          <CardDescription>{text.setup.unsupportedLead}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="vt-actions">
            <Button onClick={() => void copyAddress()}>{text.setup.otherBrowser}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setProblem(null)
                setFirst('')
                setSecond('')
                setPhase('phrase')
              }}
            >
              {text.setup.withPhrase}
            </Button>
          </div>
          {copied ? (
            <p className="vt-muted" role="status">
              {copied === 'done' ? text.setup.addressCopied : text.setup.addressFailed}
            </p>
          ) : null}
          {onBack ? (
            <button type="button" className="vt-link" onClick={onBack}>
              {text.setup.back}
            </button>
          ) : null}
        </CardContent>
      </Card>
    )

  if (phase === 'phrase')
    return (
      <Card className="vt-card">
        <CardHeader>
          <CardTitle>{text.setup.phraseTitle}</CardTitle>
          <CardDescription>{text.setup.phraseLead}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="vt-form"
            noValidate
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              submitPhrase()
            }}
          >
            <SecretField
              label={text.setup.phraseLabel}
              value={first}
              onChange={(value) => {
                setFirst(value)
                setProblem(null)
              }}
              error={problem === 'phraseShort' ? text.setup.phraseShort : null}
            />
            <SecretField
              label={text.setup.phraseRepeat}
              value={second}
              onChange={(value) => {
                setSecond(value)
                setProblem(null)
              }}
              error={problem === 'phraseMismatch' ? text.setup.phraseMismatch : null}
            />
            {problem === 'failed' ? (
              <p className="e-field-error" role="alert">
                {problemText}
              </p>
            ) : null}
            <div className="vt-actions">
              <Button type="button" onClick={() => setPhase('unsupported')} disabled={busy}>
                {text.setup.back}
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? busyLabel : submitLabel}
              </Button>
            </div>
          </form>
          {recover ? null : <Notice>{holderNoticeOf(holder, recoveryReady)}</Notice>}
        </CardContent>
      </Card>
    )

  const current = phase === 'device' ? 0 : 1
  return (
    <Card className="vt-card vt-wide">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{lead}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="vt-setup-grid">
          <div className="vt-setup-main">
            <Steps
              label={text.setup.stepsLabel}
              current={current}
              steps={[
                {
                  key: 'device',
                  title: text.setup.deviceStep,
                  decision: `${text.setup.deviceDone} · ${device}`,
                  content: (
                    <div className="vt-step">
                      <p className="vt-muted">{text.setup.deviceHint}</p>
                      <div className="vt-actions">
                        <Button variant="primary" disabled={busy} onClick={() => void registerDevice()}>
                          {busy ? text.setup.deviceBusy : text.setup.deviceButton}
                        </Button>
                      </div>
                      {problemText ? (
                        <p className="e-field-error" role="alert">
                          {problemText}
                        </p>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: 'pin',
                  title: text.setup.pinStep,
                  content: (
                    <form
                      className="vt-form"
                      noValidate
                      onSubmit={(event: FormEvent) => {
                        event.preventDefault()
                        submitPin()
                      }}
                    >
                      <SecretField
                        label={text.setup.pinLabel}
                        value={first}
                        onChange={(value) => {
                          setFirst(value)
                          setProblem(null)
                        }}
                        hint={text.setup.pinHint}
                        error={problem === 'pinShort' ? text.setup.pinShort : null}
                        pin
                        autoFocus
                      />
                      <SecretField
                        label={text.setup.pinRepeat}
                        value={second}
                        onChange={(value) => {
                          setSecond(value)
                          setProblem(null)
                        }}
                        error={problem === 'pinMismatch' ? text.setup.pinMismatch : null}
                        pin
                      />
                      {problem === 'failed' ? (
                        <p className="e-field-error" role="alert">
                          {problemText}
                        </p>
                      ) : null}
                      <div className="vt-actions">
                        <Button type="submit" variant="primary" disabled={busy}>
                          {busy ? busyLabel : submitLabel}
                        </Button>
                      </div>
                    </form>
                  ),
                },
              ]}
            />
            {recover ? <p className="vt-muted">{text.recover.note}</p> : null}
            {onBack ? (
              <button type="button" className="vt-link" onClick={onBack}>
                {recover ? text.recover.back : text.setup.back}
              </button>
            ) : null}
          </div>
          {recover ? null : <SetupAside holder={holder} ready={recoveryReady} />}
        </div>
      </CardContent>
    </Card>
  )
}

export function PendingRecoveryCard({
  status,
  holder,
  onChanged,
}: {
  status: KeyStatus
  holder: PersonBrief | null
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = status.request
  if (!request) return null
  const when = new Date(request.createdAt)
  const cancel = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await cancelRecoveryRequest(request.id)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="vt-card">
      <CardHeader>
        <CardTitle>{text.pending.title}</CardTitle>
        <CardDescription>
          {holder ? interpolate(text.pending.text, { name: holder.name }) : text.pending.textNoName}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="vt-muted">
          {interpolate(text.pending.sent, {
            date: formatCalendarDate(dayOf(request.createdAt)),
            time: hourOf(when.toISOString()),
          })}
        </p>
        {failed ? (
          <p className="e-field-error" role="alert">
            {text.pending.failed}
          </p>
        ) : null}
        <div className="vt-actions">
          <Button disabled={busy} onClick={() => void cancel()}>
            {busy ? text.pending.cancelling : text.pending.cancel}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function VaultGate({
  status,
  holder,
  recoveryReady = true,
  person,
  onChanged,
}: {
  status: KeyStatus
  holder: PersonBrief | null
  recoveryReady?: boolean
  person: { id: string; name: string }
  onChanged: () => void
}) {
  const session = useVaultSession()
  const [recovering, setRecovering] = useState(false)
  if (session) return null
  if (status.request) return <PendingRecoveryCard status={status} holder={holder} onChanged={onChanged} />
  if (!status.key)
    return (
      <KeySetupCard
        purpose="create"
        holder={holder}
        recoveryReady={recoveryReady}
        person={person}
        onDone={onChanged}
      />
    )
  if (recovering)
    return (
      <KeySetupCard
        purpose="recover"
        holder={holder}
        person={person}
        onDone={onChanged}
        onBack={() => setRecovering(false)}
      />
    )
  return <UnlockCard status={status} onForgot={() => setRecovering(true)} />
}

export function LockedNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="e-card vt-locked">
      <LockKeyOpen className="vt-mark" aria-hidden="true" />
      <h2 className="e-card-title">{title}</h2>
      <p className="e-muted">{children}</p>
    </section>
  )
}
