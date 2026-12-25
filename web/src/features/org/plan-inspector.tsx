import {
  Armchair,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Door,
  MagnifyingGlass,
  Plus,
  SquaresFour,
  Trash,
  UserMinus,
} from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { type ZoneKind, zoneKinds } from '../../../../src/org/office.js'
import {
  maxIslandColumns,
  maxIslandRows,
  type OfficePlan,
  type PlanDesk,
  type PlanFloor,
  type PlanIsland,
  type PlanRoom,
  type PlanZone,
  roomCalendarIdSchema,
} from '../../../../src/org/plan.js'
import type { PeopleRow } from '../../../../src/profile/profile.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { messages } from './messages.js'
import type { EditorSelection } from './plan-canvas.js'
import {
  floorSeatedCount,
  type IslandShape,
  type PersonCard,
  seatedCount,
  seatOf,
  seatsLostByReshape,
} from './plan-edit.js'

const text = messages.planEditor
const zoneNames = Object.fromEntries(
  Object.entries(messages.office.zones).map(([kind, name]) => [
    kind,
    name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1),
  ]),
) as typeof messages.office.zones
const zoneOptions = zoneKinds.map((kind) => ({ value: kind, label: zoneNames[kind] }))

export type InspectorActions = {
  select: (selection: EditorSelection) => void
  renameFloor: (name: string) => void
  resizeFloor: (size: { width?: number; height?: number }) => void
  moveFloor: (step: -1 | 1) => void
  removeFloor: () => void
  addIsland: (shape: IslandShape) => void
  addRoom: () => void
  addZone: (kind: ZoneKind) => void
  renameIsland: (islandId: string, label: string) => void
  reshapeIsland: (islandId: string, shape: IslandShape) => void
  moveItem: (kind: 'island' | 'room' | 'zone', id: string, x: number, y: number) => void
  removeIsland: (islandId: string) => void
  updateDesk: (deskId: string, patch: Partial<Pick<PlanDesk, 'label' | 'note'>>) => void
  seat: (deskId: string, personId: string | null) => void
  updateRoom: (
    roomId: string,
    patch: Partial<Pick<PlanRoom, 'name' | 'capacity' | 'equipment' | 'calendarId' | 'width' | 'height'>>,
  ) => void
  removeRoom: (roomId: string) => void
  updateZone: (zoneId: string, patch: Partial<Pick<PlanZone, 'kind' | 'label' | 'width' | 'height'>>) => void
  removeZone: (zoneId: string) => void
}

function TextField({
  label,
  value,
  onChange,
  hint,
  placeholder,
  maxLength = 60,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  placeholder?: string
  maxLength?: number
}) {
  const id = useId()
  return (
    <div className="pln-field">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? (
        <small id={`${id}-hint`} className="pln-hint">
          {hint}
        </small>
      ) : null}
    </div>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return (
    <div className="pln-field pln-field-number">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value)
          const next = Number.parseInt(event.target.value, 10)
          if (Number.isInteger(next) && next >= min && next <= max) onChange(next)
        }}
        onBlur={() => setDraft(String(value))}
      />
    </div>
  )
}

function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="pln-section">
      <header className="pln-section-head">
        <h2>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  )
}

function Confirm({
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="pln-confirm" role="alert">
      <p>{message}</p>
      <div className="pln-row">
        <Button size="sm" variant="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button size="sm" onClick={onCancel}>
          {text.removeCancel}
        </Button>
      </div>
    </div>
  )
}

function RemoveButton({
  label,
  confirmMessage,
  onRemove,
}: {
  label: string
  confirmMessage: string | null
  onRemove: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (asking && confirmMessage) {
    return (
      <Confirm
        message={confirmMessage}
        confirmLabel={text.removeConfirm}
        onConfirm={onRemove}
        onCancel={() => setAsking(false)}
      />
    )
  }
  return (
    <Button
      size="sm"
      variant="quiet"
      className="pln-remove"
      onClick={() => (confirmMessage ? setAsking(true) : onRemove())}
    >
      <Trash aria-hidden="true" />
      {label}
    </Button>
  )
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="sm" variant="quiet" className="pln-back" onClick={onClick}>
      <ArrowLeft aria-hidden="true" />
      {label}
    </Button>
  )
}

function PositionFields({
  kind,
  item,
  actions,
}: {
  kind: 'island' | 'room' | 'zone'
  item: { id: string; x: number; y: number }
  actions: InspectorActions
}) {
  return (
    <div className="pln-row pln-row-fields">
      <NumberField
        label={text.island.x}
        value={item.x}
        min={0}
        max={5000}
        onChange={(x) => actions.moveItem(kind, item.id, x, item.y)}
      />
      <NumberField
        label={text.island.y}
        value={item.y}
        min={0}
        max={5000}
        onChange={(y) => actions.moveItem(kind, item.id, item.x, y)}
      />
    </div>
  )
}

const deskPerson = (desk: PlanDesk, people: ReadonlyMap<string, PersonCard>) =>
  desk.personId ? (people.get(desk.personId)?.name ?? text.desk.unknownPerson) : null

function FloorPanel({
  floor,
  canMoveUp,
  canMoveDown,
  actions,
}: {
  floor: PlanFloor
  canMoveUp: boolean
  canMoveDown: boolean
  actions: InspectorActions
}) {
  const [zoneKind, setZoneKind] = useState<ZoneKind>('area')
  const zoneSelect = useId()
  const seated = floorSeatedCount(floor)
  const desks = floor.islands.reduce((total, island) => total + island.desks.length, 0)
  return (
    <>
      <Section title={text.add.heading}>
        <div className="pln-add">
          <Button size="sm" onClick={() => actions.addIsland({ rows: 2, columns: 5, headDesk: false })}>
            <SquaresFour aria-hidden="true" />
            {text.add.bench}
          </Button>
          <Button size="sm" onClick={() => actions.addIsland({ rows: 3, columns: 2, headDesk: true })}>
            <Armchair aria-hidden="true" />
            {text.add.island}
          </Button>
          <Button size="sm" onClick={actions.addRoom}>
            <Door aria-hidden="true" />
            {text.add.room}
          </Button>
        </div>
        <div className="pln-row">
          <Select
            id={zoneSelect}
            label={text.add.zoneKind}
            hideLabel
            size="sm"
            className="pln-select"
            value={zoneKind}
            options={zoneOptions}
            onChange={setZoneKind}
          />
          <Button size="sm" onClick={() => actions.addZone(zoneKind)}>
            <Plus aria-hidden="true" />
            {text.add.addZone}
          </Button>
        </div>
      </Section>
      <Section title={text.contents}>
        <p className="pln-hint">
          {interpolate(text.islandsTaken, { taken: String(seated), total: String(desks) })}
        </p>
        <ul className="pln-list">
          {floor.islands.map((island) => (
            <li key={island.id}>
              <button type="button" onClick={() => actions.select({ kind: 'island', id: island.id })}>
                <b className="pln-item-name">{island.label || text.unnamedIsland}</b>
                <small className="pln-item-meta">
                  {interpolate(text.islandsTaken, {
                    taken: String(seatedCount(island)),
                    total: String(island.desks.length),
                  })}
                </small>
              </button>
            </li>
          ))}
          {floor.rooms.map((room) => (
            <li key={room.id}>
              <button type="button" onClick={() => actions.select({ kind: 'room', id: room.id })}>
                <b className="pln-item-name">{room.name}</b>
                <small className="pln-item-meta">{plural(room.capacity, messages.office.seats)}</small>
              </button>
            </li>
          ))}
          {floor.zones.map((zone) => (
            <li key={zone.id}>
              <button type="button" onClick={() => actions.select({ kind: 'zone', id: zone.id })}>
                <b className="pln-item-name">{zone.label || zoneNames[zone.kind]}</b>
                {zone.label ? <small className="pln-item-meta">{zoneNames[zone.kind]}</small> : null}
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title={text.floor.heading}
        actions={
          <span className="pln-row">
            <Button
              size="sm"
              variant="quiet"
              disabled={!canMoveUp}
              aria-label={text.floor.moveUp}
              title={text.floor.moveUp}
              onClick={() => actions.moveFloor(-1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="quiet"
              disabled={!canMoveDown}
              aria-label={text.floor.moveDown}
              title={text.floor.moveDown}
              onClick={() => actions.moveFloor(1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </span>
        }
      >
        <TextField label={text.floor.name} value={floor.name} onChange={actions.renameFloor} />
        <div className="pln-row pln-row-fields">
          <NumberField
            label={text.floor.width}
            value={floor.width}
            min={200}
            max={5000}
            onChange={(width) => actions.resizeFloor({ width })}
          />
          <NumberField
            label={text.floor.height}
            value={floor.height}
            min={200}
            max={5000}
            onChange={(height) => actions.resizeFloor({ height })}
          />
        </div>
        <RemoveButton
          label={text.floor.remove}
          confirmMessage={
            seated > 0
              ? interpolate(text.floor.removeConfirm, {
                  floor: floor.name,
                  seated: plural(seated, text.floor.seated),
                })
              : interpolate(text.floor.removeConfirmEmpty, { floor: floor.name })
          }
          onRemove={actions.removeFloor}
        />
      </Section>
    </>
  )
}

function IslandPanel({
  island,
  people,
  actions,
}: {
  island: PlanIsland
  people: ReadonlyMap<string, PersonCard>
  actions: InspectorActions
}) {
  const [pending, setPending] = useState<IslandShape | null>(null)
  const shape: IslandShape = pending ?? {
    rows: island.rows,
    columns: island.columns,
    headDesk: island.headDesk,
  }
  const reshape = (next: IslandShape) => {
    if (seatsLostByReshape(island, next).length > 0) setPending(next)
    else {
      setPending(null)
      actions.reshapeIsland(island.id, next)
    }
  }
  const lost = pending ? seatsLostByReshape(island, pending) : []
  const seated = seatedCount(island)
  return (
    <>
      <BackButton label={text.closePanel} onClick={() => actions.select({ kind: 'floor' })} />
      <Section title={text.island.heading}>
        <TextField
          label={text.island.team}
          value={island.label}
          hint={text.island.teamHint}
          onChange={(label) => actions.renameIsland(island.id, label)}
        />
      </Section>
      <Section title={text.island.shape}>
        <div className="pln-row pln-row-fields">
          <NumberField
            label={text.island.rows}
            value={shape.rows}
            min={1}
            max={maxIslandRows}
            onChange={(rows) => reshape({ ...shape, rows })}
          />
          <NumberField
            label={text.island.columns}
            value={shape.columns}
            min={1}
            max={maxIslandColumns}
            onChange={(columns) => reshape({ ...shape, columns })}
          />
        </div>
        <Checkbox
          className="pln-check"
          checked={shape.headDesk}
          onChange={(headDesk) => reshape({ ...shape, headDesk })}
        >
          {text.island.headDesk}
        </Checkbox>
        {pending ? (
          <Confirm
            message={interpolate(
              lost.length === 1 ? text.island.shrinkWarning.one : text.island.shrinkWarning.other,
              {
                names: lost.map((desk) => deskPerson(desk, people)).join(', '),
              },
            )}
            confirmLabel={text.island.shrinkConfirm}
            onConfirm={() => {
              actions.reshapeIsland(island.id, pending)
              setPending(null)
            }}
            onCancel={() => setPending(null)}
          />
        ) : null}
      </Section>
      <Section title={text.island.position}>
        <PositionFields kind="island" item={island} actions={actions} />
      </Section>
      <Section title={text.island.desks}>
        <ul className="pln-list">
          {island.desks.map((desk) => (
            <li key={desk.id}>
              <button type="button" onClick={() => actions.select({ kind: 'desk', id: desk.id })}>
                <b className="pln-item-name">{interpolate(text.desk.heading, { label: desk.label })}</b>
                <small className="pln-item-meta">
                  {deskPerson(desk, people) ??
                    (desk.note
                      ? interpolate(messages.office.reservedFor, { note: desk.note })
                      : messages.office.freeDesk)}
                </small>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <RemoveButton
        label={text.island.remove}
        confirmMessage={
          seated > 0
            ? interpolate(text.island.removeConfirm, { seated: plural(seated, text.floor.seated) })
            : null
        }
        onRemove={() => actions.removeIsland(island.id)}
      />
    </>
  )
}

function PersonPicker({
  plan,
  desk,
  people,
  onPick,
}: {
  plan: OfficePlan
  desk: PlanDesk
  people: readonly PeopleRow[]
  onPick: (person: PeopleRow) => void
}) {
  const [query, setQuery] = useState('')
  const id = useId()
  const wanted = normalize(query)
  const matches = wanted
    ? people
        .filter((person) => person.group !== 'left' && person.id !== desk.personId)
        .filter((person) =>
          [person.name, person.preferredName ?? '', person.teamName ?? ''].some((field) =>
            normalize(field).includes(wanted),
          ),
        )
        .slice(0, 8)
    : []
  return (
    <div className="pln-picker">
      <label className="pln-search" htmlFor={id}>
        <MagnifyingGlass aria-hidden="true" />
        <span className="e-visually-hidden">{text.desk.search}</span>
        <input
          id={id}
          type="search"
          placeholder={text.desk.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {wanted && matches.length === 0 ? (
        <p className="pln-hint">{interpolate(text.desk.noMatch, { query: query.trim() })}</p>
      ) : null}
      {matches.length > 0 ? (
        <ul className="pln-list">
          {matches.map((person) => {
            const seat = seatOf(plan, person.id)
            return (
              <li key={person.id}>
                <button
                  type="button"
                  aria-label={interpolate(text.desk.place, { name: person.name })}
                  onClick={() => {
                    onPick(person)
                    setQuery('')
                  }}
                >
                  <Avatar name={person.name} personId={person.id} size="sm" />
                  <span className="pln-person">
                    <b>{person.name}</b>
                    <small>
                      {[
                        person.teamName,
                        seat
                          ? interpolate(text.desk.sitsAt, { label: seat.desk.label, floor: seat.floor.name })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

function DeskPanel({
  plan,
  island,
  desk,
  people,
  rows,
  actions,
  onMoved,
}: {
  plan: OfficePlan
  island: PlanIsland
  desk: PlanDesk
  people: ReadonlyMap<string, PersonCard>
  rows: readonly PeopleRow[]
  actions: InspectorActions
  onMoved: (message: string) => void
}) {
  const person = desk.personId ? people.get(desk.personId) : undefined
  const left = desk.personId ? rows.find((row) => row.id === desk.personId)?.group === 'left' : false
  return (
    <>
      <BackButton
        label={`${text.desk.backToIsland} ${island.label || text.unnamedIsland}`.trim()}
        onClick={() => actions.select({ kind: 'island', id: island.id })}
      />
      <Section title={interpolate(text.desk.heading, { label: desk.label })}>
        <TextField
          label={text.desk.label}
          value={desk.label}
          maxLength={12}
          onChange={(label) => actions.updateDesk(desk.id, { label })}
        />
        <TextField
          label={text.desk.note}
          value={desk.note ?? ''}
          maxLength={40}
          hint={text.desk.noteHint}
          onChange={(note) => actions.updateDesk(desk.id, { note: note.trim() ? note : null })}
        />
      </Section>
      <Section title={text.desk.who}>
        {desk.personId ? (
          <div className="pln-seated">
            <Avatar name={person?.name ?? text.desk.unknownPerson} personId={desk.personId} />
            <span className="pln-person">
              <b>{person?.name ?? text.desk.unknownPerson}</b>
              <small>
                {[person?.teamName, left ? text.desk.leftCompany : null].filter(Boolean).join(' · ')}
              </small>
            </span>
            <Button size="sm" onClick={() => actions.seat(desk.id, null)}>
              <UserMinus aria-hidden="true" />
              {text.desk.release}
            </Button>
          </div>
        ) : (
          <p className="pln-hint">{text.desk.free}</p>
        )}
        <PersonPicker
          plan={plan}
          desk={desk}
          people={rows}
          onPick={(picked) => {
            const before = seatOf(plan, picked.id)
            actions.seat(desk.id, picked.id)
            if (before && before.desk.id !== desk.id) {
              onMoved(interpolate(text.desk.moved, { name: picked.name, label: before.desk.label }))
            }
          }}
        />
      </Section>
    </>
  )
}

function RoomCalendarField({
  room,
  taken,
  onChange,
}: {
  room: PlanRoom
  taken: readonly (string | null)[]
  onChange: (calendarId: string | null) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(room.calendarId ?? '')
  const [left, setLeft] = useState(false)
  useEffect(() => {
    setDraft((current) =>
      current.trim().toLowerCase() === (room.calendarId ?? '') ? current : (room.calendarId ?? ''),
    )
  }, [room.calendarId])
  const read = roomCalendarIdSchema.safeParse(draft)
  const problem = !draft.trim()
    ? null
    : !read.success
      ? text.room.calendarInvalid
      : taken.includes(read.data)
        ? text.room.calendarTwice
        : null
  const wrong = left && problem
  return (
    <div className="pln-field">
      <label htmlFor={id}>{text.room.calendar}</label>
      <Input
        id={id}
        value={draft}
        autoComplete="off"
        spellCheck={false}
        aria-describedby={`${id}-hint`}
        aria-invalid={wrong ? true : undefined}
        onChange={(event) => {
          const next = event.target.value
          const parsed = roomCalendarIdSchema.safeParse(next)
          setDraft(next)
          setLeft(false)
          if (!next.trim()) onChange(null)
          else if (parsed.success && !taken.includes(parsed.data)) onChange(parsed.data)
        }}
        onBlur={() => setLeft(true)}
      />
      <small id={`${id}-hint`} className={wrong ? 'e-field-error' : 'pln-hint'}>
        {wrong ? problem : text.room.calendarHint}
      </small>
    </div>
  )
}

function RoomPanel({ plan, room, actions }: { plan: OfficePlan; room: PlanRoom; actions: InspectorActions }) {
  const others = plan.floors.flatMap((floor) => floor.rooms).filter((other) => other.id !== room.id)
  return (
    <>
      <BackButton label={text.closePanel} onClick={() => actions.select({ kind: 'floor' })} />
      <Section title={text.room.heading}>
        <TextField
          label={text.room.name}
          value={room.name}
          onChange={(name) => actions.updateRoom(room.id, { name })}
        />
        <NumberField
          label={text.room.capacity}
          value={room.capacity}
          min={1}
          max={500}
          onChange={(capacity) => actions.updateRoom(room.id, { capacity })}
        />
        <TextField
          label={text.room.equipment}
          value={room.equipment.join(', ')}
          hint={text.room.equipmentHint}
          onChange={(value) =>
            actions.updateRoom(room.id, {
              equipment: value
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
                .slice(0, 12),
            })
          }
        />
        <RoomCalendarField
          key={room.id}
          room={room}
          taken={others.map((other) => other.calendarId)}
          onChange={(calendarId) => actions.updateRoom(room.id, { calendarId })}
        />
      </Section>
      <Section title={text.island.position}>
        <PositionFields kind="room" item={room} actions={actions} />
        <div className="pln-row pln-row-fields">
          <NumberField
            label={text.size.width}
            value={room.width}
            min={10}
            max={5000}
            onChange={(width) => actions.updateRoom(room.id, { width })}
          />
          <NumberField
            label={text.size.height}
            value={room.height}
            min={10}
            max={5000}
            onChange={(height) => actions.updateRoom(room.id, { height })}
          />
        </div>
      </Section>
      <RemoveButton
        label={text.room.remove}
        confirmMessage={null}
        onRemove={() => actions.removeRoom(room.id)}
      />
    </>
  )
}

function ZonePanel({ zone, actions }: { zone: PlanZone; actions: InspectorActions }) {
  const kindId = useId()
  return (
    <>
      <BackButton label={text.closePanel} onClick={() => actions.select({ kind: 'floor' })} />
      <Section title={text.zone.heading}>
        <div className="pln-field">
          <label htmlFor={kindId}>{text.zone.kind}</label>
          <Select
            id={kindId}
            size="sm"
            value={zone.kind}
            options={zoneOptions}
            onChange={(kind) => actions.updateZone(zone.id, { kind })}
          />
        </div>
        <TextField
          label={text.zone.label}
          value={zone.label ?? ''}
          placeholder={zoneNames[zone.kind]}
          hint={text.zone.labelHint}
          onChange={(label) => actions.updateZone(zone.id, { label: label.trim() ? label : null })}
        />
      </Section>
      <Section title={text.island.position}>
        <PositionFields kind="zone" item={zone} actions={actions} />
        <div className="pln-row pln-row-fields">
          <NumberField
            label={text.size.width}
            value={zone.width}
            min={10}
            max={5000}
            onChange={(width) => actions.updateZone(zone.id, { width })}
          />
          <NumberField
            label={text.size.height}
            value={zone.height}
            min={10}
            max={5000}
            onChange={(height) => actions.updateZone(zone.id, { height })}
          />
        </div>
      </Section>
      <RemoveButton
        label={text.zone.remove}
        confirmMessage={null}
        onRemove={() => actions.removeZone(zone.id)}
      />
    </>
  )
}

export function PlanInspector({
  plan,
  floor,
  selection,
  people,
  rows,
  actions,
  onMoved,
}: {
  plan: OfficePlan
  floor: PlanFloor
  selection: EditorSelection
  people: ReadonlyMap<string, PersonCard>
  rows: readonly PeopleRow[]
  actions: InspectorActions
  onMoved: (message: string) => void
}) {
  const floorIndex = plan.floors.findIndex((item) => item.id === floor.id)
  const floorPanel = (
    <FloorPanel
      floor={floor}
      canMoveUp={floorIndex > 0}
      canMoveDown={floorIndex < plan.floors.length - 1}
      actions={actions}
    />
  )
  if (selection.kind === 'island') {
    const island = floor.islands.find((item) => item.id === selection.id)
    return island ? (
      <IslandPanel key={island.id} island={island} people={people} actions={actions} />
    ) : (
      floorPanel
    )
  }
  if (selection.kind === 'desk') {
    for (const island of floor.islands) {
      const desk = island.desks.find((item) => item.id === selection.id)
      if (desk) {
        return (
          <DeskPanel
            key={desk.id}
            plan={plan}
            island={island}
            desk={desk}
            people={people}
            rows={rows}
            actions={actions}
            onMoved={onMoved}
          />
        )
      }
    }
    return floorPanel
  }
  if (selection.kind === 'room') {
    const room = floor.rooms.find((item) => item.id === selection.id)
    return room ? <RoomPanel key={room.id} plan={plan} room={room} actions={actions} /> : floorPanel
  }
  if (selection.kind === 'zone') {
    const zone = floor.zones.find((item) => item.id === selection.id)
    return zone ? <ZonePanel key={zone.id} zone={zone} actions={actions} /> : floorPanel
  }
  return floorPanel
}
