import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { hasPeopleOpsAccess } from '../../session/session.js'
import { useMaybeSession } from '../../session/session-context.js'
import { Button } from '../../ui/button.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadPeople } from '../people/load.js'
import type { Insider } from './api/schemas.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'

const text = messages.insider

export function useInsider(applicationId: string) {
  const session = useMaybeSession()
  const { client } = useRecruiting()
  const people = session ? hasPeopleOpsAccess(session) : false
  const [marked, setMarked] = useState<Insider | null>(null)
  const load = useCallback(
    () => (people ? client.getApplicationInsider(applicationId) : Promise.resolve(null)),
    [applicationId, people, client],
  )
  const resource = useResource(load)
  const insider = marked ?? (resource.status === 'ready' ? resource.data : null)
  return { people, ready: resource.status === 'ready', insider, setMarked }
}

export function InsiderBadge({ insider }: { insider: Insider | null }) {
  if (!insider) return null
  return <span className="e-chip rc-insider-badge">{text.badge}</span>
}

export function InsiderJourney({ insider }: { insider: Insider }) {
  return (
    <section className="rc-insider" aria-labelledby="rc-insider-title">
      <h2 id="rc-insider-title" className="rc-insider-title">
        {text.title}
      </h2>
      <p className="rc-insider-lead">{text.lead}</p>
      {insider.markedBy ? (
        <p className="rc-insider-lead">{interpolate(text.markedBy, { name: insider.markedBy })}</p>
      ) : null}
      {insider.reading && insider.reading.rows.length > 0 ? (
        <dl className="rc-insider-rows">
          {insider.reading.rows.map((row) => (
            <div key={row.kind} className="rc-insider-row">
              <dt>{text.kinds[row.kind]}</dt>
              <dd className="rc-insider-what">
                <span className="rc-insider-value">{row.value}</span>
                {row.detail ? <span className="rc-insider-detail">{row.detail}</span> : null}
              </dd>
              <dd className={`rc-insider-tone is-${row.tone}`}>
                <StatusDot status={row.tone === 'for' ? 'ok' : 'warn'} />
                {text.tone[row.tone]}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rc-insider-lead">{insider.reading?.reason ?? text.noReading}</p>
      )}
    </section>
  )
}

export function MarkInsider({
  applicationId,
  onMarked,
}: {
  applicationId: string
  onMarked: (insider: Insider) => void
}) {
  const { client } = useRecruiting()
  const [open, setOpen] = useState(false)
  const [personId, setPersonId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const load = useCallback(
    (signal: AbortSignal) => (open ? loadPeople(signal) : Promise.resolve(null)),
    [open],
  )
  const people = useResource(load)
  const options =
    people.status === 'ready' && people.data
      ? people.data.rows
          .filter((row) => row.status === 'active')
          .map((row) => ({ value: row.id, label: row.preferredName ?? row.name }))
      : []
  const submit = async () => {
    if (!personId) return
    setBusy(true)
    setFailed(false)
    try {
      const insider = await client.markApplicationInsider(applicationId, personId)
      if (insider) onMarked(insider)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  if (!open)
    return (
      <p className="rc-insider-ask">
        {text.mark.question}
        <Button variant="tertiary" size="sm" onClick={() => setOpen(true)}>
          {text.mark.submit}
        </Button>
      </p>
    )
  return (
    <section className="rc-insider rc-insider-mark" aria-labelledby="rc-insider-mark-title">
      <h2 id="rc-insider-mark-title" className="rc-insider-title">
        {text.mark.question}
      </h2>
      <p className="rc-insider-lead">{text.mark.hint}</p>
      <div className="rc-insider-form">
        <Select
          label={text.mark.person}
          placeholder={text.mark.placeholder}
          options={options}
          value={personId}
          searchable
          onChange={setPersonId}
        />
        <div className="rc-insider-actions">
          <Button variant="primary" disabled={!personId || busy} onClick={() => void submit()}>
            {busy ? text.mark.sending : text.mark.submit}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={() => setOpen(false)}>
            {text.mark.cancel}
          </Button>
        </div>
        {failed ? (
          <p className="rc-error" role="alert">
            {text.mark.failed}
          </p>
        ) : null}
      </div>
    </section>
  )
}
