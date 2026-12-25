import { ArrowCounterClockwise, MapPin, WarningCircle, X } from '@phosphor-icons/react'
import { useEffect, useId, useRef } from 'react'
import { Link } from 'react-router'
import { isFreeDesk, type MapFloor, type OfficeMap } from '../../../../src/org/office.js'
import { interpolate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { DrawnCheck } from '../../ui/drawn-check.js'
import { messages } from './messages.js'
import { deskStatus, findDeskPlace, myDeskPlace, type OfficeViewer } from './my-desk.js'
import type { MyDesk } from './use-my-desk.js'

const text = messages.office.myDesk

type Action = { label: string; deskId: string | null; primary: boolean }

function ActionButton({ action, desk }: { action: Action; desk: MyDesk }) {
  const busy = desk.pending !== null
  return (
    <Button
      variant={action.primary ? 'primary' : 'default'}
      aria-disabled={busy}
      aria-busy={busy}
      onClick={() => {
        if (!busy) desk.choose(action.deskId)
      }}
    >
      {busy ? text.saving : action.label}
    </Button>
  )
}

export function DeskCard({
  deskId,
  viewer,
  desk,
  onClose,
  focusOnOpen = false,
}: {
  deskId: string
  viewer: OfficeViewer | undefined
  desk: MyDesk
  onClose: () => void
  focusOnOpen?: boolean
}) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus()
  }, [focusOnOpen])
  const place = findDeskPlace(desk.map, deskId)
  if (!place) return null
  const viewerId = viewer?.person.id
  const status = deskStatus(place.desk, viewerId)
  const mine = viewerId ? myDeskPlace(desk.map, viewerId) : undefined
  const where = [place.floor.name, place.island.label].filter(Boolean).join(' · ')
  const canChoose = viewer?.present ?? false
  const label = place.desk.label

  let state: string
  let action: Action | null = null
  let hint: string | null = null
  if (status.kind === 'mine') {
    state = text.card.mine
    action = canChoose ? { label: text.card.leave, deskId: null, primary: false } : null
  } else if (status.kind === 'free') {
    state = text.card.free
    if (canChoose) {
      action = { label: text.card.take, deskId, primary: true }
      hint = mine ? interpolate(text.card.moveHint, { label: mine.desk.label }) : null
    } else if (viewer) hint = text.notPresent
  } else if (status.kind === 'taken') {
    state = interpolate(text.card.taken, { name: status.person.name })
    hint = text.card.takenHint
  } else if (status.kind === 'reserved') {
    state = interpolate(text.card.reserved, { note: status.note })
    hint = text.card.reservedHint
  } else {
    state = text.card.arriving
    hint = text.card.arrivingHint
  }

  return (
    <section className={`desk-card is-${status.kind}`} aria-labelledby={titleId}>
      <header className="desk-card-head">
        <div className="desk-card-title">
          <h2 id={titleId} ref={heading} tabIndex={-1}>
            {interpolate(text.card.title, { label })}
          </h2>
          <p>{where}</p>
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
      <p className="desk-card-state">
        {status.kind === 'taken' ? (
          <Avatar name={status.person.name} personId={status.person.id} size="sm" />
        ) : (
          <span className="desk-card-dot" aria-hidden="true" />
        )}
        {state}
      </p>
      {action ? <ActionButton action={action} desk={desk} /> : null}
      {hint ? <p className="desk-card-hint">{hint}</p> : null}
      {status.kind === 'taken' ? (
        <Link className="desk-card-link" to={`/people/${status.person.id}`}>
          {interpolate(text.card.openPerson, { name: status.person.name })}
        </Link>
      ) : null}
    </section>
  )
}

export function MyDeskSummary({
  map,
  viewer,
  desk,
  onShow,
}: {
  map: OfficeMap
  viewer: OfficeViewer
  desk: MyDesk
  onShow: (deskId: string, floorId: string) => void
}) {
  const mine = myDeskPlace(map, viewer.person.id)
  const busy = desk.pending !== null
  return (
    <section className="office-mine" aria-labelledby="office-mine-title">
      <h2 className="office-h" id="office-mine-title">
        {text.heading}
      </h2>
      {mine ? (
        <div className="office-mine-box">
          <p className="office-mine-desk">
            <MapPin aria-hidden="true" />
            {interpolate(text.current, { label: mine.desk.label, floor: mine.floor.name })}
          </p>
          <div className="office-mine-actions">
            <Button size="sm" onClick={() => onShow(mine.desk.id, mine.floor.id)}>
              {text.show}
            </Button>
            {viewer.present ? (
              <Button
                size="sm"
                variant="quiet"
                aria-disabled={busy}
                aria-busy={busy}
                onClick={() => {
                  if (!busy) desk.choose(null)
                }}
              >
                {busy ? text.saving : text.leave}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="office-mine-box">
          <p className="office-mine-desk">{text.none}</p>
          <p className="office-note">{viewer.present ? text.noneHint : text.notPresent}</p>
        </div>
      )}
    </section>
  )
}

export function FreeDesks({
  floor,
  selectedId,
  onPick,
}: {
  floor: MapFloor
  selectedId: string | null
  onPick: (deskId: string) => void
}) {
  const titleId = useId()
  const groups = floor.islands
    .map((island) => ({ island, desks: island.desks.filter(isFreeDesk) }))
    .filter((group) => group.desks.length > 0)
  const total = groups.reduce((sum, group) => sum + group.desks.length, 0)
  return (
    <section className="office-free" aria-labelledby={titleId}>
      <h2 className="office-h" id={titleId}>
        {text.free.heading}
        <span className="e-num">{total}</span>
      </h2>
      {total === 0 ? (
        <p className="office-note">{text.free.none}</p>
      ) : (
        groups.map(({ island, desks }) => {
          const team = island.label || text.free.noTeam
          return (
            <fieldset key={island.id} className="office-free-group">
              <legend>{team}</legend>
              {desks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="office-free-desk"
                  aria-label={interpolate(text.free.desk, { label: item.label, team })}
                  aria-pressed={item.id === selectedId}
                  onClick={() => onPick(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </fieldset>
          )
        })
      )}
    </section>
  )
}

export function MyDeskToast({ desk }: { desk: MyDesk }) {
  const notice = desk.notice
  const follow = notice?.undo ?? notice?.retry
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
          {follow ? (
            <Button size="sm" variant="quiet" onClick={() => desk.choose(follow.deskId)}>
              {notice.undo ? <ArrowCounterClockwise aria-hidden="true" /> : null}
              {notice.undo ? text.done.undo : text.failed.retry}
            </Button>
          ) : null}
          <button
            type="button"
            className="desk-toast-close"
            aria-label={text.dismiss}
            title={text.dismiss}
            onClick={desk.dismiss}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
