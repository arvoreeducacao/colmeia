import { useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { Select } from '../../ui/select.js'
import { type CheckAction, type CheckResult, type ExecutorStatus, orderCheck } from './api.js'
import { messages } from './messages.js'

const t = messages.executor

type System = ExecutorStatus['systems'][number]

export function abilityOf(system: System): string {
  if (system.grant && system.revoke) return t.ability.both
  if (system.grant) return t.ability.grant
  if (system.revoke) return t.ability.revoke
  return t.ability.none
}

export function readAtLabel(readAt: string | null, now: Date = new Date()): string {
  if (!readAt) return t.notRead
  const at = new Date(readAt)
  return at.toDateString() === now.toDateString()
    ? interpolate(t.readToday, {
        time: at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      })
    : interpolate(t.readBefore, {
        date: at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      })
}

export function resultLabel(result: CheckResult): string {
  if (result.ok) {
    const base = t.outcome[result.outcome]
    return result.detail ? `${base} ${result.detail}` : base
  }
  const known = t.refusal[result.error as keyof typeof t.refusal]
  return result.detail ?? known ?? t.refusal.failed
}

export function ExecutorPanel({
  status,
  check = orderCheck,
}: {
  status: ExecutorStatus
  check?: typeof orderCheck
}) {
  return (
    <div className="ac-setup-panel">
      <p className="e-muted">{status.mode === 'on' ? t.on : t.read}</p>
      {status.error ? (
        <p className="ac-error" role="alert">
          {status.error}
        </p>
      ) : (
        <p className="e-muted">{readAtLabel(status.readAt)}</p>
      )}
      {status.systems.length === 0 ? (
        <ListEmpty title={t.empty} />
      ) : (
        <ul className="ac-systems">
          {status.systems.map((system) => (
            <li key={system.id}>
              <span className="ac-systems-name">{system.name}</span>
              <span className="e-muted">{abilityOf(system)}</span>
            </li>
          ))}
        </ul>
      )}
      {status.canCheck && status.systems.length > 0 ? (
        <CheckForm systems={status.systems} check={check} />
      ) : null}
    </div>
  )
}

function CheckForm({ systems, check }: { systems: System[]; check: typeof orderCheck }) {
  const emailId = useId()
  const [system, setSystem] = useState(
    (systems.find((item) => item.grant || item.revoke) ?? systems[0])?.id ?? '',
  )
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<CheckAction | null>(null)
  const [result, setResult] = useState<CheckResult | null>(null)
  const run = async (action: CheckAction) => {
    setBusy(action)
    setResult(null)
    try {
      setResult(await check({ action, system, email: email.trim() }))
    } catch {
      setResult({ ok: false, error: 'failed', detail: null })
    } finally {
      setBusy(null)
    }
  }
  const ready = busy === null && system !== '' && email.trim().toLowerCase().startsWith('teste-colmeia')
  return (
    <form className="ac-check" onSubmit={(event) => event.preventDefault()}>
      <h3 className="ac-check-title">{t.check.title}</h3>
      <p className="e-muted">{t.check.hint}</p>
      <Select
        label={t.check.system}
        size="sm"
        value={system}
        options={systems.map((item) => ({ value: item.id, label: item.name }))}
        onChange={setSystem}
      />
      <label htmlFor={emailId} className="ac-field-label">
        {t.check.email}
      </label>
      <Input
        id={emailId}
        type="email"
        maxLength={200}
        value={email}
        placeholder={t.check.placeholder}
        onChange={(event) => {
          setEmail(event.target.value)
          setResult(null)
        }}
      />
      <div className="ac-check-actions">
        <Button type="button" disabled={!ready} onClick={() => void run('grant')}>
          {busy === 'grant' ? t.check.busy : t.check.grant}
        </Button>
        <Button type="button" disabled={!ready} onClick={() => void run('revoke')}>
          {busy === 'revoke' ? t.check.busy : t.check.revoke}
        </Button>
      </div>
      <p className={result && !result.ok ? 'ac-error' : 'e-muted'} role="status">
        {result ? resultLabel(result) : ''}
      </p>
    </form>
  )
}
