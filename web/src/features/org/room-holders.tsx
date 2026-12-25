import { Link } from 'react-router'
import type { RoomHolder } from '../../../../src/org/room-booking.js'
import { Avatar } from '../../ui/avatar.js'
import { messages } from './messages.js'
import { whenShort } from './room-agenda.js'

const shown = 4

export function RoomHolders({
  holders,
  now,
  timeZone,
}: {
  holders: readonly RoomHolder[]
  now: Date
  timeZone: string
}) {
  if (holders.length === 0) return null
  return (
    <ul className="room-holders" aria-label={messages.office.booking.card.holders}>
      {holders.slice(0, shown).map((holder) => (
        <li key={`${holder.person.id} ${holder.startsAt}`}>
          <Avatar name={holder.person.name} personId={holder.person.id} />
          <span>
            <Link to={`/people/${holder.person.id}`}>{holder.person.name}</Link>
            <small>{whenShort(holder, now, timeZone)}</small>
          </span>
        </li>
      ))}
    </ul>
  )
}
