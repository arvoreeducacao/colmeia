import { CheckCircle, EnvelopeSimple, WarningCircle, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button } from '../../ui/button.js'
import { AccountRow, AccountRowLoading } from './account-row.js'
import type { RecruitingClient } from './api/client.js'
import { type Mailbox, type MailboxResult, mailboxResults, type OpeningDetail } from './api/schemas.js'
import { formatRelativeTime } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.mailbox

export const mailboxParam = 'mailbox'
export const mailboxReturnKey = 'colmeia.mailboxReturn'
export const mailboxFallbackPath = '/openings/settings'

export type MailboxOutcome = MailboxResult | 'unknown'

export function mailboxOutcome(code: string | null): MailboxOutcome | null {
  if (!code) return null
  return mailboxResults.find((result) => result === code) ?? 'unknown'
}

export function safeReturnPath(path: string | null | undefined): string | null {
  if (!path?.startsWith('/') || path.startsWith('//') || path.startsWith('/api/')) return null
  return path
}

export function mailboxReturnTarget(search: string, stored: string | null): string | null {
  const code = new URLSearchParams(search).get(mailboxParam)
  if (!code) return null
  const path = safeReturnPath(stored) ?? mailboxFallbackPath
  return `${path}?${mailboxParam}=${encodeURIComponent(code)}`
}

function readStoredReturn(): string | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(mailboxReturnKey)
  } catch {
    return null
  }
}

export function mailboxHomeRedirect(search: string): string | null {
  return mailboxReturnTarget(search, readStoredReturn())
}

export function startMailboxConnect(client: RecruitingClient): void {
  try {
    sessionStorage.setItem(mailboxReturnKey, window.location.pathname)
  } catch {}
  window.location.assign(client.mailboxConnectUrl())
}

export function needsConnect(mailbox: Mailbox): boolean {
  return mailbox.available && (!mailbox.connected || mailbox.needsReconnect)
}

export function MailboxNoticeView({
  outcome,
  connected = text.results.connected,
  onClose,
}: {
  outcome: MailboxOutcome
  connected?: string
  onClose: () => void
}) {
  const ok = outcome === 'connected'
  return (
    <div className={ok ? 'rc-notice' : 'rc-notice warn'} role={ok ? 'status' : 'alert'}>
      {ok ? (
        <CheckCircle className="rc-notice-icon" weight="fill" aria-hidden="true" />
      ) : (
        <WarningCircle className="rc-notice-icon" weight="fill" aria-hidden="true" />
      )}
      <p>{ok ? connected : text.results[outcome]}</p>
      <Button size="sm" variant="quiet" aria-label={text.close} onClick={onClose}>
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

export function MailboxNotice({ connected }: { connected?: string } = {}) {
  const [params, setParams] = useSearchParams()
  const code = params.get(mailboxParam)
  const [outcome, setOutcome] = useState<MailboxOutcome | null>(null)

  useEffect(() => {
    const next = mailboxOutcome(code)
    if (!next) return
    setOutcome(next)
    setParams(
      (current) => {
        current.delete(mailboxParam)
        return current
      },
      { replace: true },
    )
  }, [code, setParams])

  if (!outcome) return null
  return <MailboxNoticeView outcome={outcome} connected={connected} onClose={() => setOutcome(null)} />
}

export function MailboxCardView({
  mailbox,
  now,
  onConnect,
  onDisconnect,
}: {
  mailbox: Mailbox
  now: Date
  onConnect: () => void
  onDisconnect: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const email = mailbox.email ?? ''

  const disconnect = () => {
    setState('busy')
    onDisconnect().then(
      () => {
        setState('idle')
        setConfirming(false)
      },
      () => setState('failed'),
    )
  }

  const row = mailbox.needsReconnect
    ? {
        dot: 'warn' as const,
        state: text.needsReconnect,
        action: (
          <Button size="sm" variant="primary" onClick={onConnect}>
            {text.reconnect}
          </Button>
        ),
      }
    : mailbox.connected
      ? {
          dot: 'ok' as const,
          state: mailbox.connectedAt
            ? interpolate(text.connectedAs, { email, when: formatRelativeTime(mailbox.connectedAt, now) })
            : interpolate(text.connectedAsNow, { email }),
          action: (
            <Button size="sm" onClick={() => setConfirming(true)}>
              {text.disconnect}
            </Button>
          ),
        }
      : {
          dot: 'idle' as const,
          state: text.notConnected,
          action: (
            <Button size="sm" variant="primary" onClick={onConnect}>
              {text.connectAccount}
            </Button>
          ),
        }

  return (
    <AccountRow
      icon={<EnvelopeSimple />}
      title={text.title}
      what={text.what}
      status={row.dot}
      state={row.state}
      actions={confirming ? null : row.action}
    >
      {confirming ? (
        <fieldset className="rc-confirm rc-account-confirm">
          <legend className="rc-confirm-text">{interpolate(text.confirmDisconnect, { email })}</legend>
          <Button size="sm" variant="primary" disabled={state === 'busy'} onClick={disconnect}>
            {text.confirm}
          </Button>
          <Button size="sm" disabled={state === 'busy'} onClick={() => setConfirming(false)}>
            {text.cancel}
          </Button>
        </fieldset>
      ) : null}
      {state === 'failed' ? (
        <p className="rc-error" role="alert">
          {messages.actionFailed}
        </p>
      ) : null}
    </AccountRow>
  )
}

export function MailboxCardLoading() {
  return (
    <div role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <AccountRowLoading icon={<EnvelopeSimple />} title={text.title} what={text.what} />
    </div>
  )
}

export function MailboxSettings() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getMailbox(), [client])
  const { state, reload, replace } = useLoader(load)
  const [notice, setNotice] = useState('')

  if (state.status === 'loading') return <MailboxCardLoading />
  if (state.status === 'error') {
    return (
      <p className="rc-error rc-account-error" role="alert">
        {messages.loadError.title}{' '}
        <Button size="sm" variant="quiet" onClick={reload}>
          {messages.loadError.retry}
        </Button>
      </p>
    )
  }
  if (!state.data.available) return null
  return (
    <>
      <MailboxCardView
        mailbox={state.data}
        now={new Date()}
        onConnect={() => startMailboxConnect(client)}
        onDisconnect={async () => {
          await client.disconnectMailbox()
          replace({ ...state.data, connected: false, email: null, connectedAt: null, needsReconnect: false })
          setNotice(text.disconnected)
        }}
      />
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
    </>
  )
}

export function MailboxPromptView({ mailbox, onConnect }: { mailbox: Mailbox; onConnect: () => void }) {
  if (!needsConnect(mailbox)) return null
  return (
    <aside className="rc-mailbox-prompt" aria-label={text.title}>
      <EnvelopeSimple className="rc-mailbox-prompt-icon" aria-hidden="true" />
      <p>
        <b>{text.prompt.title}</b>
        <span className="rc-mailbox-prompt-text">
          {mailbox.needsReconnect ? text.prompt.reconnect : text.prompt.text}
        </span>
      </p>
      <Button size="sm" variant="primary" onClick={onConnect}>
        {mailbox.needsReconnect ? text.reconnect : text.connect}
      </Button>
    </aside>
  )
}

export function openedByViewer(opening: Pick<OpeningDetail, 'openedBy'>, personId: string): boolean {
  return Boolean(opening.openedBy && opening.openedBy.id === personId)
}

function LoadedMailboxPrompt() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getMailbox(), [client])
  const { state } = useLoader(load)
  if (state.status !== 'ready') return null
  return <MailboxPromptView mailbox={state.data} onConnect={() => startMailboxConnect(client)} />
}

export function MailboxPrompt({ opening }: { opening: Pick<OpeningDetail, 'openedBy'> }) {
  const session = useSession()
  if (!openedByViewer(opening, session.person.id)) return null
  return <LoadedMailboxPrompt />
}
