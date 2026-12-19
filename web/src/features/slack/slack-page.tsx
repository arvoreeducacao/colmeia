import { Chat, Check, CheckCircle, Lock, WarningCircle, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import {
  disconnectSlack,
  loadSlackConnection,
  type SlackConnection,
  type SlackResult,
  slackParam,
  slackResult,
  startSlackConnect,
} from './api.js'
import { messages } from './messages.js'

const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
})

export function connectedSinceLabel(connectedAt: string | null): string | null {
  if (!connectedAt) return null
  const date = new Date(connectedAt)
  if (Number.isNaN(date.getTime())) return null
  return interpolate(messages.connection.since, { date: dateFormat.format(date) })
}

export function SlackResultNotice({ result, onClose }: { result: SlackResult; onClose: () => void }) {
  const ok = result === 'connected'
  const text = messages.results[result]
  return (
    <div className={ok ? 'sl-notice ok' : 'sl-notice err'} role={ok ? 'status' : 'alert'}>
      {ok ? (
        <CheckCircle className="sl-notice-icon" weight="fill" aria-hidden="true" />
      ) : (
        <WarningCircle className="sl-notice-icon" weight="fill" aria-hidden="true" />
      )}
      <p>
        <b>{text.title}</b>
        {text.text ? ` ${text.text}` : ''}
      </p>
      <Button size="sm" variant="quiet" aria-label={messages.closeNotice} onClick={onClose}>
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

export function useSlackResult(): [SlackResult | null, () => void] {
  const [params, setParams] = useSearchParams()
  const code = params.get(slackParam)
  const [result, setResult] = useState<SlackResult | null>(() => slackResult(code))

  useEffect(() => {
    const next = slackResult(code)
    if (!next) return
    setResult(next)
    setParams(
      (current) => {
        current.delete(slackParam)
        return current
      },
      { replace: true },
    )
  }, [code, setParams])

  return [result, () => setResult(null)]
}

function Logo() {
  return (
    <span className="sl-logo">
      <Chat weight="fill" aria-hidden="true" />
    </span>
  )
}

export function SlackConnectionView({
  connection,
  email,
  onConnect,
  onDisconnect,
}: {
  connection: SlackConnection
  email: string
  onConnect: () => void
  onDisconnect: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const confirmRef = useRef<HTMLElement>(null)
  const disconnectRef = useRef<HTMLDivElement>(null)
  const touched = useRef(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')

  useEffect(() => {
    if (!touched.current) return
    if (confirming) confirmRef.current?.focus()
    else disconnectRef.current?.querySelector('button')?.focus()
  }, [confirming])

  const open = (next: boolean) => {
    touched.current = true
    setConfirming(next)
  }

  const disconnect = () => {
    setState('busy')
    onDisconnect().then(
      () => {
        setState('idle')
        open(false)
      },
      () => setState('failed'),
    )
  }

  if (!connection.available) {
    return (
      <div className="sl-box">
        <div className="sl-conn">
          <Logo />
          <div className="sl-conn-text">
            <h2>{messages.connection.unavailable}</h2>
            <p className="e-muted">{messages.connection.unavailableText}</p>
          </div>
        </div>
      </div>
    )
  }

  if (!connection.connected) {
    return (
      <div className="sl-box">
        <div className="sl-conn">
          <Logo />
          <div className="sl-conn-text">
            <h2>{messages.connection.notConnected}</h2>
            <p className="e-muted">{messages.connection.notConnectedText}</p>
          </div>
          <div className="sl-conn-actions">
            <Button variant="primary" onClick={onConnect}>
              {messages.connection.connect}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const since = connectedSinceLabel(connection.connectedAt)
  return (
    <div className="sl-box">
      <div className="sl-conn">
        <Logo />
        <div className="sl-conn-text">
          <h2>{email}</h2>
          <p className="sl-state">
            <span className="e-dot ok" aria-hidden="true" />
            {since ?? messages.connection.connectedNoDate}
          </p>
        </div>
        {confirming ? null : (
          <div ref={disconnectRef} className="sl-conn-actions">
            <Button onClick={() => open(true)}>{messages.connection.disconnect}</Button>
          </div>
        )}
      </div>
      {confirming ? (
        <section ref={confirmRef} tabIndex={-1} className="sl-confirm" aria-label={messages.confirm.title}>
          <p>
            <b>{messages.confirm.title}</b> {messages.confirm.text}
          </p>
          <div className="sl-confirm-actions">
            <Button variant="primary" disabled={state === 'busy'} onClick={disconnect}>
              {messages.confirm.confirm}
            </Button>
            <Button disabled={state === 'busy'} onClick={() => open(false)}>
              {messages.confirm.cancel}
            </Button>
          </div>
          {state === 'failed' ? (
            <p className="sl-error" role="alert">
              {messages.confirm.failed}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

function ReadingItem({
  icon,
  title,
  text,
}: {
  icon: 'ok' | 'locked' | 'never'
  title: string
  text?: string
}) {
  return (
    <li className="sl-item">
      {icon === 'ok' ? <Check className="sl-icon ok" weight="bold" aria-hidden="true" /> : null}
      {icon === 'locked' ? <Lock className="sl-icon locked" weight="fill" aria-hidden="true" /> : null}
      {icon === 'never' ? <X className="sl-icon never" weight="bold" aria-hidden="true" /> : null}
      <span>
        {title}
        {text ? <small>{text}</small> : null}
      </span>
    </li>
  )
}

export function SlackReading() {
  const { reads, output, never } = messages.reading
  return (
    <div className="sl-two">
      <section className="sl-box sl-list" aria-labelledby="sl-reads">
        <h2 id="sl-reads">{reads.title}</h2>
        <ul>
          {reads.items.map((item) => (
            <ReadingItem key={item.title} icon="ok" title={item.title} text={item.text} />
          ))}
        </ul>
        <h2 id="sl-output" className="sl-second">
          {output.title}
        </h2>
        <ul aria-labelledby="sl-output">
          {output.items.map((item) => (
            <ReadingItem key={item.title} icon="locked" title={item.title} text={item.text} />
          ))}
        </ul>
      </section>
      <section className="sl-box sl-list" aria-labelledby="sl-never">
        <h2 id="sl-never">{never.title}</h2>
        <ul>
          {never.items.map((item) => (
            <ReadingItem key={item} icon="never" title={item} />
          ))}
        </ul>
      </section>
    </div>
  )
}

export function SlackPage() {
  const session = useSession()
  const [result, closeResult] = useSlackResult()
  const resource = useResource(loadSlackConnection)
  const [disconnected, setDisconnected] = useState(false)
  const [status, setStatus] = useState('')

  return (
    <>
      <PageHeader title={messages.title} />
      <div className="e-body">
        <ModelHead eyebrow={shellMessages.modes.me} title={messages.title} />
        <div className="sl-page">
          {result ? <SlackResultNotice result={result} onClose={closeResult} /> : null}
          <ResourceView
            resource={resource}
            loading={messages.loading}
            shape="list"
            rows={1}
            error={messages.loadError}
          >
            {(data) => (
              <SlackConnectionView
                connection={disconnected ? { ...data, connected: false, connectedAt: null } : data}
                email={session.person.workEmail}
                onConnect={startSlackConnect}
                onDisconnect={async () => {
                  await disconnectSlack()
                  setDisconnected(true)
                  setStatus(messages.confirm.done)
                }}
              />
            )}
          </ResourceView>
          <SlackReading />
          <p className="e-visually-hidden" role="status">
            {status}
          </p>
        </div>
      </div>
    </>
  )
}
