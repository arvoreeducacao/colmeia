import { type FormEvent, useCallback, useId, useMemo, useState } from 'react'
import { localClock, localDate } from '../../../../src/admission/time.js'
import {
  type BookingRefusal,
  type BookRoomRequest,
  type RoomBooking,
  type RoomSlot,
  withoutSlot,
} from '../../../../src/org/room-booking.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { WorkingLine } from '../../shell/brand-mark.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { TimeInput } from '../../ui/time-input.js'
import { messages } from './messages.js'
import {
  type BookingForm,
  busyText,
  clockRange,
  dayStrip,
  firstConflict,
  formLength,
  formOf,
  formSlot,
  lastBookableDate,
  mergeSlots,
  moveStart,
  nextFreeStart,
  suggestedForm,
  timeProblem,
} from './room-agenda.js'
import { type Rooms, refusalText } from './use-rooms.js'

const text = messages.office.booking.form

export type BookingTarget = { roomId: string; roomName: string; details: string; booking?: RoomBooking }

function DayAgenda({
  busy,
  chosen,
  conflict,
  date,
  timeZone,
}: {
  busy: readonly RoomSlot[]
  chosen: RoomSlot | null
  conflict: boolean
  date: string
  timeZone: string
}) {
  const strip = dayStrip(busy, chosen, date, timeZone)
  const place = ({ left, width }: { left: number; width: number }) => ({
    left: `${left}%`,
    width: `${width}%`,
  })
  return (
    <>
      <div className="room-day" aria-hidden="true">
        <div className="room-day-line">
          {strip.hours.map((hour) => (
            <i key={hour.label} style={{ left: `${hour.left}%` }} />
          ))}
          {strip.busy.map((block) => (
            <span key={block.startsAt} className="room-day-busy" style={place(block)} />
          ))}
          {strip.chosen ? (
            <span
              className={conflict ? 'room-day-chosen is-conflict' : 'room-day-chosen'}
              style={place(strip.chosen)}
            />
          ) : null}
        </div>
        <div className="room-day-hours">
          {strip.hours.map((hour) => (
            <small key={hour.label} style={{ left: `${hour.left}%` }}>
              {hour.label}
            </small>
          ))}
        </div>
      </div>
      <p className="room-day-text">{busyText(busy, timeZone)}</p>
    </>
  )
}

function SubjectField({
  value,
  error,
  onChange,
}: {
  value: string
  error: string | undefined
  onChange: (value: string) => void
}) {
  const field = { label: text.subject, hint: text.subjectHint, error }
  const ids = useFieldIds(field)
  return (
    <div className="e-field">
      <FieldLabel ids={ids} label={field.label} />
      <Input
        id={ids.controlId}
        value={value}
        maxLength={120}
        autoComplete="off"
        aria-describedby={ids.describedBy}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes ids={ids} hint={field.hint} error={error} />
    </div>
  )
}

export function RoomBookingForm({
  target,
  rooms,
  onClose,
}: {
  target: BookingTarget
  rooms: Rooms
  onClose: () => void
}) {
  const { roomId, booking } = target
  const timeZone = rooms.agendas?.timeZone ?? 'America/Sao_Paulo'
  const known = rooms.agendas?.rooms.find((agenda) => agenda.roomId === roomId)
  const [form, setForm] = useState<BookingForm>(() =>
    booking ? formOf(booking, timeZone) : suggestedForm(known, rooms.now, timeZone),
  )
  const [length, setLength] = useState(() => formLength(form))
  const [tried, setTried] = useState(false)
  const [refusal, setRefusal] = useState<BookingRefusal | 'failed' | null>(null)
  const timesId = useId()
  const { loadDay } = rooms
  const { date } = form
  const today = localDate(rooms.now, timeZone)
  const last = lastBookableDate(rooms.now, timeZone)
  const inReach = date !== null && date >= today && date <= last
  const load = useCallback(
    async (signal: AbortSignal) => {
      void refusal
      if (!date || !inReach) return null
      const day = await loadDay(signal, date)
      return { date, busy: day.rooms.find((agenda) => agenda.roomId === roomId)?.busy ?? null }
    },
    [loadDay, date, inReach, roomId, refusal],
  )
  const day = useResource(load)
  const own = useMemo(
    () => (booking ? { startsAt: booking.startsAt, endsAt: booking.endsAt } : undefined),
    [booking],
  )
  const reading = day.status === 'loading' || (day.status === 'ready' && day.data?.date !== date)
  const loaded = day.status === 'ready' && day.data?.date === date ? day.data : null
  const busy = loaded?.busy ? (own ? withoutSlot(loaded.busy, own) : mergeSlots(loaded.busy)) : null
  const slot = formSlot(form, timeZone)
  const problem = timeProblem(form, timeZone, rooms.now, own)
  const conflict = slot && busy && !problem ? firstConflict(busy, slot) : null
  const next = slot && busy && conflict ? nextFreeStart(busy, slot) : null
  const nextClock =
    next && localDate(new Date(next), timeZone) === date ? localClock(new Date(next), timeZone) : null
  const timeError = conflict
    ? interpolate(text.conflict, { range: clockRange(conflict, timeZone) })
    : tried && problem
      ? text.problems[problem]
      : null
  const change = (patch: Partial<BookingForm>) => {
    setRefusal(null)
    setForm((current) => ({ ...current, ...patch }))
  }
  const startAt = (from: string | null) => change(moveStart(form, from, length))
  const endAt = (to: string | null) => {
    setLength(formLength({ from: form.from, to }) ?? length)
    change({ to })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    const title = form.title.trim()
    if (!title || !slot || problem || conflict || rooms.busy) return
    const request: BookRoomRequest = { title, ...slot }
    const outcome = booking ? await rooms.change(booking, request) : await rooms.book(roomId, request)
    if (outcome.status === 'booked') onClose()
    else setRefusal(outcome.status)
  }

  return (
    <form className="room-form" noValidate onSubmit={(event) => void submit(event)}>
      <SubjectField
        value={form.title}
        error={tried && !form.title.trim() ? text.subjectMissing : undefined}
        onChange={(title) => change({ title })}
      />
      <DatePicker
        label={text.date}
        display="long"
        value={date}
        min={today}
        max={last}
        today={today}
        error={tried && !date ? text.dateMissing : undefined}
        onChange={(value) => change({ date: value })}
      />
      <fieldset className="room-times" aria-describedby={timeError ? timesId : undefined}>
        <legend className="e-visually-hidden">{text.times}</legend>
        <TimeInput label={text.from} value={form.from} step={15} onChange={startAt} />
        <TimeInput label={text.to} value={form.to} step={15} onChange={endAt} />
      </fieldset>
      <div className="room-form-status" role="status">
        {timeError ? (
          <p id={timesId} className="e-field-error">
            {timeError}
          </p>
        ) : null}
      </div>
      {nextClock ? (
        <Button size="sm" className="room-next" onClick={() => startAt(nextClock)}>
          {interpolate(text.useNext, { time: nextClock })}
        </Button>
      ) : null}
      <section className="room-agenda" aria-label={text.agenda} aria-busy={day.status === 'loading'}>
        <h3 className="e-label">{text.agenda}</h3>
        {date && busy ? (
          <DayAgenda busy={busy} chosen={slot} conflict={conflict !== null} date={date} timeZone={timeZone} />
        ) : (
          <p className={reading ? 'room-day-text has-working-line' : 'room-day-text'}>
            {reading ? <WorkingLine /> : null}
            {reading ? text.loading : text.unread}
          </p>
        )}
      </section>
      {refusal ? (
        <p className="e-field-error" role="alert">
          {refusalText(refusal)}
        </p>
      ) : null}
      <div className="room-form-actions">
        <Button onClick={onClose}>{text.cancel}</Button>
        <Button type="submit" variant="primary" aria-disabled={rooms.busy} aria-busy={rooms.busy}>
          {rooms.busy ? <WorkingLine /> : null}
          {rooms.busy ? (booking ? text.savingEdit : text.saving) : booking ? text.saveEdit : text.save}
        </Button>
      </div>
    </form>
  )
}

export function RoomBookingDialog({
  target,
  rooms,
  onClose,
}: {
  target: BookingTarget | null
  rooms: Rooms
  onClose: () => void
}) {
  const title = target?.booking ? text.editTitle : text.title
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={interpolate(title, { room: target?.roomName ?? '' })}
      description={target?.details}
      className="room-dialog"
    >
      {target ? <RoomBookingForm target={target} rooms={rooms} onClose={onClose} /> : null}
    </Dialog>
  )
}
