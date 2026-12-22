import { WhatsappLogo } from '@phosphor-icons/react'
import { useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import type { CodingInvitable } from './api/schemas.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'

const text = messages.codingInvite

export type Way = 'email' | 'whatsapp'

const choices = (['email', 'whatsapp'] as const).map((id) => ({ id, label: text.ways[id] }))
const namesOf = (people: readonly CodingInvitable[]) =>
  people.map((person) => firstName(person.candidateName)).join(', ')

export function useWay(invited: readonly CodingInvitable[]) {
  const [way, setWay] = useState<Way>('email')
  const closed = invited.filter((person) => person.whatsappClosed)
  return {
    way,
    setWay,
    closed,
    others: invited.length - closed.length,
    byEmail: closed.length > 0 && way === 'email',
  }
}

export function WayPicker({ state }: { state: ReturnType<typeof useWay> }) {
  const { way, setWay, closed, others } = state
  if (closed.length === 0) return null
  const reachable = closed.filter((person) => person.hasEmail)
  const unreachable = closed.filter((person) => !person.hasEmail)
  return (
    <div className="rc-way" role="status">
      <p>
        <WhatsappLogo aria-hidden="true" />
        <span>{interpolate(plural(closed.length, text.closed), { names: namesOf(closed) })}</span>
      </p>
      {reachable.length ? (
        <>
          <ChoiceGroup label={text.way} choices={choices} value={way} onChange={setWay} />
          <p className="rc-plan-hint">
            {way === 'whatsapp'
              ? text.wayHints.whatsapp
              : others > 0
                ? text.wayHints.email
                : text.wayHints.emailOnly}
          </p>
        </>
      ) : null}
      {unreachable.length ? (
        <p className="rc-plan-hint">{interpolate(text.noEmail, { names: namesOf(unreachable) })}</p>
      ) : null}
    </div>
  )
}
