import { CheckCircle, LinkedinLogo, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { LinkedInConnection } from './api/schemas.js'
import { formatRelativeTime } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.linkedIn

type Attempt = 'idle' | 'busy' | 'opened' | 'failed'

export function LinkedInCardView({
  linkedIn,
  now,
  onConnect,
}: {
  linkedIn: LinkedInConnection
  now: Date
  onConnect: () => Promise<void>
}) {
  const titleId = useId()
  const [attempt, setAttempt] = useState<Attempt>('idle')
  const connect = () => {
    setAttempt('busy')
    onConnect().then(
      () => setAttempt('opened'),
      () => setAttempt('failed'),
    )
  }
  const status = linkedIn.status
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.title}</h2>
        <p className="rc-setup-sub">{text.sub}</p>
      </header>
      <div className="rc-box rc-mailbox">
        <p className="rc-mailbox-line">
          {status === 'active' ? (
            <CheckCircle className="rc-mailbox-icon" weight="fill" aria-hidden="true" />
          ) : attempt === 'opened' || status === 'connecting' ? (
            <StatusDot status="idle" />
          ) : status === 'disconnected' ? (
            <WarningCircle className="rc-mailbox-icon warn" weight="fill" aria-hidden="true" />
          ) : (
            <LinkedinLogo className="rc-mailbox-icon" aria-hidden="true" />
          )}
          {status === 'active' ? (
            <span>
              <b>{text.connected}</b>
              {linkedIn.connectedAt ? (
                <span className="e-muted">
                  {' · '}
                  {interpolate(text.connectedSince, { when: formatRelativeTime(linkedIn.connectedAt, now) })}
                </span>
              ) : null}
            </span>
          ) : (
            <span>
              {attempt === 'opened' || status === 'connecting'
                ? attempt === 'opened'
                  ? text.opened
                  : text.connecting
                : status === 'disconnected'
                  ? text.disconnected
                  : text.notConnected}
            </span>
          )}
        </p>
        {status === 'active' ? <p className="rc-setup-sub">{text.limits}</p> : null}
        {status === 'active' ? null : (
          <div className="rc-mailbox-actions">
            <Button
              size="sm"
              variant={attempt === 'opened' || status === 'connecting' ? undefined : 'primary'}
              disabled={attempt === 'busy'}
              onClick={connect}
            >
              {attempt === 'opened' || status === 'connecting'
                ? text.again
                : status === 'disconnected'
                  ? text.reconnect
                  : text.connect}
            </Button>
          </div>
        )}
        {attempt === 'failed' ? (
          <p className="rc-error" role="alert">
            {text.failed}
          </p>
        ) : null}
      </div>
    </section>
  )
}

export function LinkedInSettings() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getLinkedIn(), [client])
  const { state, replace } = useLoader(load)
  if (state.status !== 'ready' || !state.data.available) return null
  return (
    <LinkedInCardView
      linkedIn={state.data}
      now={new Date()}
      onConnect={async () => {
        const tab = window.open('', '_blank')
        try {
          const url = await client.connectLinkedIn()
          if (tab) tab.location.href = url
          else window.open(url, '_blank', 'noopener,noreferrer')
          replace({ ...state.data, status: state.data.status === 'active' ? 'active' : 'connecting' })
        } catch (error) {
          tab?.close()
          throw error
        }
      }}
    />
  )
}
