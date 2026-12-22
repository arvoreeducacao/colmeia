import { useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import type { Application, ContactDecision } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.contactOffer

export function ContactOfferNotice({
  offer,
  name,
  onSettle,
}: {
  offer: NonNullable<Application['contactOffer']>
  name: string
  onSettle: (decision: ContactDecision) => Promise<void>
}) {
  const titleId = useId()
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const settle = (decision: ContactDecision['decision']) => {
    setState('busy')
    onSettle({
      decision,
      name: offer.name?.offered ?? null,
      phone: offer.phone?.offered ?? null,
    }).then(
      () => setState('idle'),
      () => setState('failed'),
    )
  }
  const rows = [
    ...(offer.phone
      ? [{ label: text.phone, current: offer.phone.current ?? text.noPhone, offered: offer.phone.offered }]
      : []),
    ...(offer.name ? [{ label: text.name, current: offer.name.current, offered: offer.name.offered }] : []),
  ]
  const byEmail = !offer.phone || offer.phone.current === null
  return (
    <section className="rc-insider" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-insider-title">
        {offer.phone ? text.title : text.nameTitle}
      </h2>
      <p className="rc-insider-lead">{interpolate(byEmail ? text.leadEmail : text.lead, { name })}</p>
      <table className="rc-contact-offer">
        <thead>
          <tr>
            <td />
            <th scope="col">{text.current}</th>
            <th scope="col">{text.offered}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.current}</td>
              <td>{row.offered}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rc-insider-actions">
        <Button disabled={state === 'busy'} onClick={() => settle('accept')}>
          {text.accept}
        </Button>
        <Button variant="quiet" disabled={state === 'busy'} onClick={() => settle('refuse')}>
          {text.refuse}
        </Button>
      </div>
      {state === 'failed' ? (
        <p className="rc-error" role="alert">
          {text.failed}
        </p>
      ) : null}
    </section>
  )
}
