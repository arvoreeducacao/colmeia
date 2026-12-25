import { WarningCircle, X } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import type { RoomBooking } from '../../../../src/org/room-booking.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { DrawnCheck } from '../../ui/drawn-check.js'
import { messages } from './messages.js'
import { isRunning, whenLabel } from './room-agenda.js'
import type { Rooms } from './use-rooms.js'

const text = messages.office.booking.mine

function BookingRow({
  booking,
  rooms,
  onShow,
  onChange,
}: {
  booking: RoomBooking
  rooms: Rooms
  onShow: (booking: RoomBooking) => void
  onChange: (booking: RoomBooking) => void
}) {
  const [asking, setAsking] = useState(false)
  const timeZone = rooms.agendas?.timeZone ?? 'America/Sao_Paulo'
  const room = booking.roomName
  const when = whenLabel(booking, rooms.now, timeZone)
  const running = isRunning(booking, rooms.now)
  const confirm = running ? text.confirmRelease : text.confirmCancel
  return (
    <li className="room-booking">
      <button
        type="button"
        className="room-booking-main"
        title={interpolate(text.show, { room })}
        onClick={() => onShow(booking)}
      >
        <b>{room}</b>
        <span>{when}</span>
        <small>{booking.title}</small>
      </button>
      {booking.answer === 'accepted' ? null : (
        <p className={booking.answer === 'declined' ? 'room-booking-note is-declined' : 'room-booking-note'}>
          {booking.answer === 'declined' ? text.declined : text.waiting}
        </p>
      )}
      <div className="room-booking-actions">
        <Button
          size="sm"
          aria-label={interpolate(text.changeLabel, { room, when })}
          onClick={() => onChange(booking)}
        >
          {text.change}
        </Button>
        <ConfirmPopover
          open={asking}
          onOpenChange={setAsking}
          align="start"
          trigger={
            <Button
              size="sm"
              aria-label={interpolate(running ? text.releaseLabel : text.cancelLabel, { room, when })}
            >
              {running ? text.release : text.cancel}
            </Button>
          }
          title={confirm.title}
          text={confirm.text}
          confirmLabel={confirm.confirm}
          cancelLabel={confirm.keep}
          busy={rooms.busy}
          onConfirm={() => {
            void rooms.release(booking).then(() => setAsking(false))
          }}
        />
        {booking.url ? (
          <a
            className="desk-card-link"
            href={booking.url}
            target="_blank"
            rel="noreferrer"
            aria-label={interpolate(text.inviteLabel, { room, when })}
          >
            {text.invite}
          </a>
        ) : null}
      </div>
    </li>
  )
}

export function MyBookings({
  rooms,
  onShow,
  onChange,
}: {
  rooms: Rooms
  onShow: (booking: RoomBooking) => void
  onChange: (booking: RoomBooking) => void
}) {
  const titleId = useId()
  if (rooms.status !== 'ready') return null
  return (
    <section className="office-mine" aria-labelledby={titleId}>
      <h2 className="office-h" id={titleId}>
        {text.heading}
        {rooms.mine.length > 0 ? <span className="e-num">{rooms.mine.length}</span> : null}
      </h2>
      {rooms.mine.length === 0 ? (
        <div className="office-mine-box">
          <p className="office-note">{text.none}</p>
        </div>
      ) : (
        <ul className="office-list">
          {rooms.mine.map((booking) => (
            <BookingRow
              key={booking.id}
              booking={booking}
              rooms={rooms}
              onShow={onShow}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

export function RoomsToast({ rooms }: { rooms: Rooms }) {
  const { notice } = rooms
  return (
    <div className="desk-toast-region" role="status" aria-live="polite">
      {notice ? (
        <div className={`desk-toast is-${notice.tone}`}>
          {notice.tone === 'success' ? (
            <DrawnCheck key={notice.message} />
          ) : (
            <WarningCircle aria-hidden="true" weight="fill" />
          )}
          <p>{notice.message}</p>
          <button
            type="button"
            className="desk-toast-close"
            aria-label={messages.office.myDesk.dismiss}
            title={messages.office.myDesk.dismiss}
            onClick={rooms.dismiss}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
