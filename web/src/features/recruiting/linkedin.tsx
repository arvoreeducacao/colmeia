import { LinkedinLogo } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { AccountRow } from './account-row.js'
import type { LinkedInConnection } from './api/schemas.js'
import { formatClock, formatClockOrDay, formatRelativeTime, formatWhen } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.linkedIn

export const linkedInLinkMinutes = 20

type LinkedInLine = {
  dot: 'ok' | 'warn' | 'risk' | 'idle'
  state: string
  action: 'disconnect' | 'reconnectNow' | 'unchecked' | 'again' | 'reconnect' | 'connect'
}

export function linkedInLine(
  linkedIn: LinkedInConnection,
  now: Date,
  waitingUntil: Date | null,
): LinkedInLine {
  const since = linkedIn.connectedAt ? formatRelativeTime(linkedIn.connectedAt, now) : null
  const session = linkedIn.session ?? null
  if (linkedIn.status === 'active' && session?.state === 'down') {
    const when = formatWhen(session.failingSince ?? session.lastFailedAt ?? now.toISOString(), now)
    return {
      dot: 'risk',
      state: interpolate(session.profile ? text.downAs : text.down, {
        name: session.profile?.name ?? '',
        when,
      }),
      action: 'reconnectNow',
    }
  }
  if (linkedIn.status === 'active' && (!session || session.state === 'unknown')) {
    return {
      dot: 'warn',
      state: session?.lastOkAt
        ? interpolate(text.unchecked, { when: formatClockOrDay(session.lastOkAt, now) })
        : text.uncheckedNow,
      action: 'unchecked',
    }
  }
  if (linkedIn.status === 'active') {
    const name = session?.profile?.name
    const state = name
      ? interpolate(since ? text.connectedAs : text.connectedAsNow, { name, when: since ?? '' })
      : since
        ? interpolate(text.connected, { when: since })
        : text.connectedNow
    return { dot: 'ok', state, action: 'disconnect' }
  }
  if (linkedIn.status === 'connecting') {
    return {
      dot: 'warn',
      state: waitingUntil ? interpolate(text.opened, { time: formatClock(waitingUntil) }) : text.connecting,
      action: 'again',
    }
  }
  if (linkedIn.status === 'disconnected')
    return { dot: 'warn', state: text.disconnected, action: 'reconnect' }
  return { dot: 'idle', state: text.notConnected, action: 'connect' }
}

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
  const action = (label: string, primary = false) => (
    <Button size="sm" variant={primary ? 'primary' : undefined} disabled={state === 'busy'} onClick={connect}>
      {label}
    </Button>
  )
  const disconnectAction = (
    <Button size="sm" onClick={() => setConfirming(true)}>
      {text.disconnect}
    </Button>
  )
  const line = linkedInLine(linkedIn, now, waitingUntil)
  const row = {
    dot: line.dot,
    state: line.state,
    actions:
      line.action === 'disconnect' ? (
        disconnectAction
      ) : line.action === 'unchecked' ? (
        <>
          {action(text.reconnectNow)}
          {disconnectAction}
        </>
      ) : (
        action(text[line.action], line.action === 'reconnectNow')
      ),
  }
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
          const keepsWorking = state.data.status === 'active' && state.data.session?.state !== 'down'
          replace({ ...state.data, status: keepsWorking ? 'active' : 'connecting' })
        } catch (error) {
          tab?.close()
          throw error
        }
      }}
      onDisconnect={async () => {
        await client.disconnectLinkedIn()
        setWaitingUntil(null)
        replace({ ...state.data, status: null, connectedAt: null, session: null })
      }}
    />
  )
}
