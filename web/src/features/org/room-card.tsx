import { ArrowSquareOut, X } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { localClock } from '../../../../src/admission/time.js'
import type { MapFloor, Room } from '../../../../src/org/office.js'
import type { RoomBooking } from '../../../../src/org/room-booking.js'
import { interpolate } from '../../i18n/format.js'
import { WorkingLine } from '../../shell/brand-mark.js'
import { Button } from '../../ui/button.js'
import { roomDetails } from './floor-plan.js'
import { messages } from './messages.js'
import { canExtend, holdersFrom, isRunning, type QuickChoice, quickChoices } from './room-agenda.js'
import { RoomHolders } from './room-holders.js'
import type { Rooms } from './use-rooms.js'

const text = messages.office.booking

const capital = (value: string) => value.charAt(0).toLocaleUpperCase('pt-BR') + value.slice(1)

function OutLink({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <a className="desk-card-link room-out" href={href} target="_blank" rel="noreferrer" title={title}>
      {children}
      <ArrowSquareOut aria-hidden="true" />
      <span className="e-visually-hidden">. {title}</span>
    </a>
  )
}

function QuickUse({
  choices,
  busy,
  timeZone,
  onUse,
}: {
  choices: QuickChoice[]
  busy: boolean
  timeZone: string
  onUse: (choice: QuickChoice) => void
}) {
  const titleId = useId()
  if (choices.length === 0) return null
  return (
    <fieldset className="room-quick" aria-labelledby={titleId}>
      <span id={titleId}>{text.card.now}</span>
      {choices.map((choice) => (
        <Button
          key={choice.slot.endsAt}
          size="sm"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onUse(choice)
          }}
        >
          {choice.minutes === null
            ? interpolate(text.card.untilNext, { time: localClock(new Date(choice.slot.endsAt), timeZone) })
            : text.card.minutes[String(choice.minutes)]}
        </Button>
      ))}
    </fieldset>
  )
}

export function RoomCard({
  floor,
  room,
  rooms,
  onBook,
  onClose,
  focusOnOpen = false,
}: {
  floor: MapFloor
  room: Room
  rooms: Rooms
  onBook: () => void
  onClose: () => void
  focusOnOpen?: boolean
}) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus()
  }, [focusOnOpen])
  const agenda = rooms.agendas?.rooms.find((candidate) => candidate.roomId === room.id)
  const timeZone = rooms.agendas?.timeZone ?? 'America/Sao_Paulo'
  const current = rooms.states.get(room.id)
  const mine = rooms.mine.find((booking) => booking.roomId === room.id && isRunning(booking, rooms.now))
  const holders = agenda
    ? holdersFrom(agenda, rooms.now).filter(
        (holder) => !mine || Date.parse(holder.startsAt) !== Date.parse(mine.startsAt),
      )
    : []
  const kind = mine ? 'mine' : (current?.state.kind ?? 'unknown')

  return (
    <section className={`desk-card room-card is-${kind}`} aria-labelledby={titleId}>
      <header className="desk-card-head">
        <div className="desk-card-title">
          <h2 id={titleId} ref={heading} tabIndex={-1}>
            {room.name}
          </h2>
          <p>{[floor.name, roomDetails(room)].join(' · ')}</p>
        </div>
        <button
          type="button"
          className="desk-card-close"
          aria-label={text.card.close}
          title={text.card.close}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      {agenda && current ? (
        <>
          <p className="desk-card-state">
            <span className="desk-card-dot" aria-hidden="true" />
            {mine
              ? interpolate(text.card.mine, { time: localClock(new Date(mine.endsAt), timeZone) })
              : capital(current.label)}
          </p>
          <RoomHolders holders={holders} now={rooms.now} timeZone={timeZone} />
          {mine ? (
            <RunningActions booking={mine} busySlots={agenda.busy} rooms={rooms} />
          ) : (
            <QuickUse
              choices={quickChoices(current.state, rooms.now)}
              busy={rooms.busy}
              timeZone={timeZone}
              onUse={({ slot }) => {
                void rooms.book(room.id, { title: text.form.defaultTitle, ...slot }).then((outcome) => {
                  if (outcome.status !== 'booked') rooms.announce(outcome.status)
                })
              }}
            />
          )}
          <div className="room-card-actions">
            <Button variant={mine ? 'default' : 'primary'} onClick={onBook}>
              {current.state.kind === 'busy' || mine ? text.card.bookOther : text.card.book}
            </Button>
            {current.state.kind === 'busy' && !mine && !current.holder ? (
              <OutLink href={agenda.calendarUrl} title={text.card.whoHint}>
                {text.card.who}
              </OutLink>
            ) : null}
            {mine?.url ? (
              <OutLink href={mine.url} title={text.card.inviteHint}>
                {text.card.invite}
              </OutLink>
            ) : null}
          </div>
        </>
      ) : (
        <Unavailable rooms={rooms} />
      )}
    </section>
  )
}

function Unavailable({ rooms }: { rooms: Rooms }) {
  if (rooms.status === 'loading')
    return (
      <p className="desk-card-hint has-working-line">
        <WorkingLine />
        {text.card.loading}
      </p>
    )
  if (rooms.status !== 'failed') return <p className="desk-card-hint">{text.card.off}</p>
  return (
    <>
      <p className="desk-card-hint">{text.card.failed}</p>
      <Button size="sm" onClick={rooms.retry}>
        {text.card.retry}
      </Button>
    </>
  )
}

function RunningActions({
  booking,
  busySlots,
  rooms,
}: {
  booking: RoomBooking
  busySlots: Parameters<typeof canExtend>[1]
  rooms: Rooms
}) {
  const act = (action: () => void) => () => {
    if (!rooms.busy) action()
  }
  return (
    <div className="room-card-actions">
      {canExtend(booking, busySlots) ? (
        <Button variant="primary" aria-disabled={rooms.busy} onClick={act(() => rooms.extend(booking))}>
          {text.card.extend}
        </Button>
      ) : null}
      <Button aria-disabled={rooms.busy} onClick={act(() => void rooms.release(booking))}>
        {text.card.release}
      </Button>
    </div>
  )
}
