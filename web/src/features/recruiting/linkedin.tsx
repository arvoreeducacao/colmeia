import { LinkedinLogo } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { AccountRow } from './account-row.js'
import type { LinkedInConnection } from './api/schemas.js'
import { formatClock, formatRelativeTime } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.linkedIn

export const linkedInLinkMinutes = 20

export function LinkedInCardView({
  linkedIn,
  now,
  waitingUntil = null,
  onConnect,
  onDisconnect,
}: {
  linkedIn: LinkedInConnection
  now: Date
  waitingUntil?: Date | null
  onConnect: () => Promise<void>
  onDisconnect: () => Promise<void>
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'disconnect-failed'>('idle')
  const [confirming, setConfirming] = useState(false)
  const connect = () => {
    setState('busy')
    onConnect().then(
      () => setState('idle'),
      () => setState('failed'),
    )
  }
  const disconnect = () => {
    setState('busy')
    onDisconnect().then(
      () => {
        setState('idle')
        setConfirming(false)
      },
      () => setState('disconnect-failed'),
    )
  }
  const status = linkedIn.status
  const action = (label: string) => (
    <Button size="sm" disabled={state === 'busy'} onClick={connect}>
      {label}
    </Button>
  )
  const row =
    status === 'active'
      ? {
          dot: 'ok' as const,
          state: linkedIn.connectedAt
            ? interpolate(text.connected, { when: formatRelativeTime(linkedIn.connectedAt, now) })
            : text.connectedNow,
          actions: (
            <Button size="sm" onClick={() => setConfirming(true)}>
              {text.disconnect}
            </Button>
          ),
        }
      : status === 'connecting'
        ? {
            dot: 'warn' as const,
            state: waitingUntil
              ? interpolate(text.opened, { time: formatClock(waitingUntil) })
              : text.connecting,
            actions: action(text.again),
          }
        : status === 'disconnected'
          ? { dot: 'warn' as const, state: text.disconnected, actions: action(text.reconnect) }
          : { dot: 'idle' as const, state: text.notConnected, actions: action(text.connect) }
  return (
    <AccountRow
      icon={<LinkedinLogo />}
      title={text.title}
      what={text.what}
      status={row.dot}
      state={row.state}
      actions={confirming ? null : row.actions}
    >
      {confirming ? (
        <fieldset className="rc-confirm rc-account-confirm">
          <legend className="rc-confirm-text">{text.confirmDisconnect}</legend>
          <Button size="sm" variant="primary" disabled={state === 'busy'} onClick={disconnect}>
            {text.confirm}
          </Button>
          <Button size="sm" disabled={state === 'busy'} onClick={() => setConfirming(false)}>
            {text.cancel}
          </Button>
        </fieldset>
      ) : null}
      {state === 'disconnect-failed' ? (
        <p className="rc-error" role="alert">
          {messages.actionFailed}
        </p>
      ) : null}
      {state === 'failed' ? (
        <p className="rc-error" role="alert">
          {text.failed}
        </p>
      ) : null}
    </AccountRow>
  )
}

export function LinkedInSettings() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getLinkedIn(), [client])
  const { state, replace } = useLoader(load)
  const [waitingUntil, setWaitingUntil] = useState<Date | null>(null)
  const status = state.status === 'ready' ? state.data.status : null

  const refresh = useCallback(() => {
    client.getLinkedIn().then(replace, () => {})
  }, [client, replace])

  useEffect(() => {
    if (status !== 'connecting') return
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [status, refresh])

  useEffect(() => {
    if (!waitingUntil) return
    const timer = window.setTimeout(
      () => {
        setWaitingUntil(null)
        refresh()
      },
      Math.max(0, waitingUntil.getTime() - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [waitingUntil, refresh])

  if (state.status !== 'ready' || !state.data.available) return null
  return (
    <LinkedInCardView
      linkedIn={state.data}
      now={new Date()}
      waitingUntil={waitingUntil}
      onConnect={async () => {
        const tab = window.open('', '_blank')
        try {
          const url = await client.connectLinkedIn()
          if (tab) tab.location.href = url
          else window.open(url, '_blank', 'noopener,noreferrer')
          setWaitingUntil(new Date(Date.now() + linkedInLinkMinutes * 60_000))
          replace({ ...state.data, status: state.data.status === 'active' ? 'active' : 'connecting' })
        } catch (error) {
          tab?.close()
          throw error
        }
      }}
      onDisconnect={async () => {
        await client.disconnectLinkedIn()
        setWaitingUntil(null)
        replace({ ...state.data, status: null, connectedAt: null })
      }}
    />
  )
}
