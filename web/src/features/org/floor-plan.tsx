import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChairSide, MapDesk, MapFloor, Room, Zone } from '../../../../src/org/office.js'
import { interpolate, plural } from '../../i18n/format.js'
import { messages } from './messages.js'
import { arrowDirections, deskStatus, nearestDesk } from './my-desk.js'
import type { OfficeSelection } from './office-search.js'
import { floorStats } from './office-search.js'
import { PlanFace } from './plan-face.js'
import { type RoomStates, type RoomStatus, roomStatusText } from './room-agenda.js'
import { shortName } from './search.js'

const text = messages.office
const pickText = messages.office.myDesk.desk

export const deskHeight = 32
export const chairGap = 12
export const wall = 20

export function roomDetails(room: Room): string {
  return [plural(room.capacity, text.seats), ...room.equipment].join(' · ')
}

function Windows({ floor }: { floor: MapFloor }) {
  const right = floor.width - wall
  const bottom = floor.height - wall
  const across = Array.from({ length: Math.floor((right - 80) / 120) }, (_, index) => 60 + index * 120)
  const down = Array.from({ length: Math.floor((bottom - 260) / 110) }, (_, index) => 240 + index * 110)
  return (
    <g className="plan-window">
      {across.map((x) => (
        <line key={`b${x}`} x1={x} y1={bottom} x2={x + 80} y2={bottom} />
      ))}
      {down.map((y) => (
        <line key={`l${y}`} x1={wall} y1={y} x2={wall} y2={y + 70} />
      ))}
    </g>
  )
}

const tableHeight = 34
const stateRoom = 78

function RoomShape({
  room,
  selected,
  status,
  faceClip,
}: {
  room: Room
  selected: boolean
  status: RoomStatus | undefined
  faceClip: string
}) {
  const tableWidth = Math.min(room.width - 80, 140)
  const tableTop = status ? Math.max(room.height * 0.55, stateRoom) : room.height * 0.55
  const hasTable = !status || tableTop + tableHeight + 8 <= room.height
  const tableX = room.x + (room.width - tableWidth) / 2
  const holder = status?.holder?.person
  const face = hasTable
    ? { cx: tableX + 18, cy: room.y + tableTop + tableHeight / 2 }
    : { cx: room.x + room.width - 24, cy: room.y + 24 }
  return (
    <g
      className={`plan-room${status?.state.kind === 'busy' ? ' is-busy' : ''}${selected ? ' is-selected' : ''}`}
    >
      <rect className="plan-room-box" x={room.x} y={room.y} width={room.width} height={room.height} />
      {hasTable ? (
        <rect
          className="plan-furniture"
          x={tableX}
          y={room.y + tableTop}
          width={tableWidth}
          height={tableHeight}
          rx={6}
        />
      ) : null}
      <text className="plan-room-name" x={room.x + 14} y={room.y + 26}>
        {room.name}
      </text>
      <text className="plan-small" x={room.x + 14} y={room.y + 46}>
        {roomDetails(room)}
      </text>
      {status ? (
        <text className="plan-small plan-room-state" x={room.x + 14} y={room.y + 64}>
          {status.label}
        </text>
      ) : null}
      {holder ? <PlanFace person={holder} {...face} r={13} clip={faceClip} /> : null}
      {holder && hasTable ? (
        <text className="plan-small plan-holder" x={face.cx + 20} y={face.cy + 4}>
          {shortName({ name: holder.name, preferredName: null })}
        </text>
      ) : null}
    </g>
  )
}

function ZoneShape({ zone, hatch }: { zone: Zone; hatch: string }) {
  const { x, y, width, height } = zone
  const label = zone.label || text.zones[zone.kind]
  const centerX = x + width / 2
  if (zone.kind === 'entrance') {
    const upright = height > width
    const centerY = y + height / 2
    return (
      <g className="plan-zone">
        <rect className="plan-entrance" x={x} y={y} width={width} height={height} rx={3} />
        <text
          className="plan-small plan-entrance-name"
          x={centerX}
          y={centerY + 4}
          textAnchor="middle"
          transform={upright ? `rotate(-90 ${centerX} ${centerY})` : undefined}
        >
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'area') {
    return (
      <g className="plan-zone">
        <rect className="plan-area" x={x} y={y} width={width} height={height} rx={6} />
        <text className="plan-island" x={x + 12} y={y + 20}>
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'elevators') {
    const size = Math.min(height - 16, (width - 12) / 2)
    return (
      <g className="plan-zone">
        {[x, x + size + 12].map((left) => (
          <g key={left}>
            <rect className="plan-fixture" x={left} y={y} width={size} height={size} />
            <line className="plan-mark" x1={left} y1={y} x2={left + size} y2={y + size} />
            <line className="plan-mark" x1={left + size} y1={y} x2={left} y2={y + size} />
          </g>
        ))}
        <text className="plan-small" x={centerX} y={y + height - 2} textAnchor="middle">
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'restrooms') {
    return (
      <g className="plan-zone">
        <rect
          className="plan-fixture"
          x={x}
          y={y}
          width={width}
          height={height}
          style={{ fill: `url(#${hatch})` }}
        />
        <text className="plan-small" x={centerX} y={y + height / 2 + 4} textAnchor="middle">
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'stairs') {
    const steps = Array.from({ length: Math.floor(height / 9) }, (_, index) => y + 6 + index * 9)
    return (
      <g className="plan-zone">
        <rect className="plan-fixture" x={x} y={y} width={width} height={height} />
        {steps.map((stepY) => (
          <line key={stepY} className="plan-mark" x1={x} y1={stepY} x2={x + width} y2={stepY} />
        ))}
        <text className="plan-small" x={centerX} y={y + height + 18} textAnchor="middle">
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'reception') {
    return (
      <g className="plan-zone">
        <path className="plan-desk-curve" d={`M${x} ${y + 22} Q${centerX} ${y} ${x + width} ${y + 22}`} />
        <text className="plan-small" x={centerX} y={y + 48} textAnchor="middle">
          {label}
        </text>
      </g>
    )
  }
  if (zone.kind === 'booths') {
    const boothWidth = (width - 14) / 2
    return (
      <g className="plan-zone">
        {[x, x + boothWidth + 14].map((left) => (
          <g key={left}>
            <rect className="plan-booth" x={left} y={y} width={boothWidth} height={height} rx={4} />
            <circle className="plan-furniture" cx={left + boothWidth / 2} cy={y + height / 2 - 6} r={8} />
          </g>
        ))}
        <text className="plan-small" x={centerX} y={y + height + 20} textAnchor="middle">
          {label}
        </text>
      </g>
    )
  }
  const tableX = centerX
  const tableY = y + height / 2 + 30
  const chairs = [0, 60, 120, 180, 240, 300].map((degrees) => {
    const radians = (degrees * Math.PI) / 180
    return { cx: tableX + 56 * Math.cos(radians), cy: tableY + 56 * Math.sin(radians) }
  })
  return (
    <g className="plan-zone">
      <rect className="plan-kitchen" x={x} y={y} width={width} height={height} />
      <rect className="plan-furniture" x={x + 20} y={y + 20} width={width - 40} height={26} rx={3} />
      <circle className="plan-furniture" cx={tableX} cy={tableY} r={40} />
      {chairs.map((chair) => (
        <circle key={`${chair.cx}-${chair.cy}`} className="plan-chair" cx={chair.cx} cy={chair.cy} r={8} />
      ))}
      <text className="plan-room-name plan-kitchen-name" x={x + 16} y={y + 74}>
        {label}
      </text>
    </g>
  )
}

function chairAt(desk: MapDesk, side: ChairSide): { cx: number; cy: number } {
  const centerX = desk.x + desk.width / 2
  const centerY = desk.y + deskHeight / 2
  if (side === 'up') return { cx: centerX, cy: desk.y - chairGap }
  if (side === 'down') return { cx: centerX, cy: desk.y + deskHeight + chairGap }
  if (side === 'left') return { cx: desk.x - chairGap, cy: centerY }
  return { cx: desk.x + desk.width + chairGap, cy: centerY }
}

export function deskTitle(desk: MapDesk, viewerId?: string): string {
  const label = interpolate(text.deskTitle, { label: desk.label })
  const status = deskStatus(desk, viewerId)
  if (status.kind === 'mine') return `${label} · ${text.mineDesk}`
  if (status.kind === 'taken') return `${label} · ${status.person.name}`
  if (status.kind === 'arriving') return `${label} · ${text.arrivingDesk}`
  if (status.kind === 'reserved') return `${label} · ${interpolate(text.reservedFor, { note: status.note })}`
  return `${label} · ${text.freeDesk}`
}

export function deskName(desk: MapDesk, viewerId?: string): string {
  const status = deskStatus(desk, viewerId)
  const label = desk.label
  if (status.kind === 'mine') return interpolate(pickText.mine, { label })
  if (status.kind === 'taken') return interpolate(pickText.taken, { label, name: status.person.name })
  if (status.kind === 'arriving') return interpolate(pickText.arriving, { label })
  if (status.kind === 'reserved') return interpolate(pickText.reserved, { label, note: status.note })
  return interpolate(pickText.free, { label })
}

function DeskShape({
  desk,
  selected,
  viewerId,
  titled,
  faceClip,
}: {
  desk: MapDesk
  selected: boolean
  viewerId?: string
  titled: boolean
  faceClip: string
}) {
  const centerX = desk.x + desk.width / 2
  const centerY = desk.y + deskHeight / 2
  const status = deskStatus(desk, viewerId)
  const reserved = status.kind === 'reserved' || status.kind === 'arriving'
  return (
    <g
      className={`plan-desk${desk.person ? ' is-taken' : ''}${reserved ? ' is-reserved' : ''}${status.kind === 'mine' ? ' is-mine' : ''}${selected ? ' is-selected' : ''}`}
    >
      {titled ? <title>{deskTitle(desk, viewerId)}</title> : null}
      <circle className="plan-chair" {...chairAt(desk, desk.chair)} r={8} />
      <rect className="plan-desk-box" x={desk.x} y={desk.y} width={desk.width} height={deskHeight} rx={3} />
      {desk.person ? (
        <PlanFace person={desk.person} cx={centerX} cy={centerY} r={12} clip={faceClip} />
      ) : (
        <text className="plan-desk-label" x={centerX} y={centerY + 4} textAnchor="middle">
          {desk.label}
        </text>
      )}
    </g>
  )
}

function SeatPill({ desk, lastRowY }: { desk: MapDesk; lastRowY: number }) {
  if (!desk.person) return null
  const label = interpolate(text.seatPill, {
    name: shortName({ name: desk.person.name, preferredName: null }),
    label: desk.label,
  })
  const width = label.length * 6.6 + 20
  const centerX = desk.x + desk.width / 2
  const pillY = lastRowY + deskHeight + 24
  return (
    <g className="plan-pill">
      <rect x={centerX - width / 2} y={pillY} width={width} height={20} rx={10} />
      <text x={centerX} y={pillY + 14} textAnchor="middle">
        {label}
      </text>
    </g>
  )
}

export type DeskPicking = {
  viewerId?: string
  onPick: (deskId: string | null) => void
  onPickRoom?: (roomId: string | null) => void
  rooms?: RoomStates
}

export function roomPickName(room: Room, rooms: RoomStates | undefined): string {
  const status = rooms?.get(room.id)
  const details = [roomDetails(room), status?.label, status?.holder?.person.name].filter(Boolean).join(', ')
  return interpolate(text.booking.pick, { room: room.name, details })
}

type DeskTip = { deskId: string; x: number; y: number }

function firstDesk(desks: readonly MapDesk[]): MapDesk | undefined {
  return [...desks].sort((a, b) => a.y - b.y || a.x - b.x)[0]
}

function PickLayer({
  floor,
  selectedId,
  selectedRoomId,
  picking,
}: {
  floor: MapFloor
  selectedId: string | null
  selectedRoomId: string | null
  picking: DeskPicking
}) {
  const desks = floor.islands.flatMap((island) => island.desks)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [tip, setTip] = useState<DeskTip | null>(null)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const onFloor = (id: string | null | undefined) => (id && desks.some((desk) => desk.id === id) ? id : null)
  const mine = desks.find((desk) => picking.viewerId && desk.person?.id === picking.viewerId)
  const tabbable = onFloor(focusId) ?? onFloor(selectedId) ?? mine?.id ?? firstDesk(desks)?.id ?? null
  const tipped = tip ? desks.find((desk) => desk.id === tip.deskId) : undefined

  useEffect(() => {
    if (!tip) return
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [tip])

  const showTip = (desk: MapDesk, element: HTMLElement) => {
    const box = element.getBoundingClientRect()
    setTip({ deskId: desk.id, x: box.left + box.width / 2, y: box.top })
  }
  const hideTip = (desk: MapDesk) => setTip((current) => (current?.deskId === desk.id ? null : current))

  const keys = (event: KeyboardEvent<HTMLButtonElement>, desk: MapDesk) => {
    if (event.key === 'Escape' && selectedId) {
      event.preventDefault()
      picking.onPick(null)
      return
    }
    const direction = arrowDirections[event.key]
    if (!direction) return
    event.preventDefault()
    const next = nearestDesk(desks, desk, direction)
    if (!next) return
    setFocusId(next.id)
    buttons.current.get(next.id)?.focus()
  }

  return (
    <g className="plan-pick">
      {picking.onPickRoom
        ? floor.rooms.map((room) => (
            <foreignObject key={room.id} x={room.x} y={room.y} width={room.width} height={room.height}>
              <button
                type="button"
                className="plan-pick-desk plan-pick-room"
                aria-label={roomPickName(room, picking.rooms)}
                aria-pressed={room.id === selectedRoomId}
                onClick={() => picking.onPickRoom?.(room.id)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !selectedRoomId) return
                  event.preventDefault()
                  picking.onPickRoom?.(null)
                }}
              />
            </foreignObject>
          ))
        : null}
      {desks.map((desk) => (
        <foreignObject key={desk.id} x={desk.x} y={desk.y} width={desk.width} height={deskHeight}>
          <button
            type="button"
            className="plan-pick-desk"
            ref={(node) => {
              if (node) buttons.current.set(desk.id, node)
              else buttons.current.delete(desk.id)
            }}
            data-desk-id={desk.id}
            aria-label={deskName(desk, picking.viewerId)}
            aria-pressed={desk.id === selectedId}
            tabIndex={desk.id === tabbable ? 0 : -1}
            onClick={() => picking.onPick(desk.id)}
            onKeyDown={(event) => keys(event, desk)}
            onFocus={(event) => {
              setFocusId(desk.id)
              showTip(desk, event.currentTarget)
            }}
            onBlur={() => hideTip(desk)}
            onPointerEnter={(event) => showTip(desk, event.currentTarget)}
            onPointerLeave={() => hideTip(desk)}
          />
        </foreignObject>
      ))}
      {tip && tipped
        ? createPortal(
            <div className="plan-tip" style={{ left: tip.x, top: tip.y }}>
              {deskTitle(tipped, picking.viewerId)}
            </div>,
            document.body,
          )
        : null}
    </g>
  )
}

export function planSummary(floor: MapFloor): string {
  const { desks, taken } = floorStats(floor)
  const rooms = plural(floor.rooms.length, text.rooms)
  if (desks === 0) return rooms
  return interpolate(text.planSummary, {
    rooms,
    desks: interpolate(plural(taken, text.desksTaken), { total: String(desks) }),
  })
}

const contentMargin = 40

export type PlanBounds = { x: number; y: number; width: number; height: number }

export function planBounds(floor: MapFloor): PlanBounds {
  const boxes = [
    ...floor.rooms,
    ...floor.zones,
    ...floor.islands.flatMap((island) =>
      island.desks.map((desk) => ({ x: desk.x, y: desk.y, width: desk.width, height: deskHeight })),
    ),
  ]
  let left = 0
  let top = 0
  let right = floor.width
  let bottom = floor.height
  for (const box of boxes) {
    if (box.x < 0) left = Math.min(left, box.x - contentMargin)
    if (box.y < 0) top = Math.min(top, box.y - contentMargin)
    if (box.x + box.width > floor.width) right = Math.max(right, box.x + box.width + contentMargin)
    if (box.y + box.height > floor.height) bottom = Math.max(bottom, box.y + box.height + contentMargin)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function FloorPlan({
  floor,
  selection,
  picking,
  children,
}: {
  floor: MapFloor
  selection: OfficeSelection | null
  picking?: DeskPicking
  children?: ReactNode
}) {
  const id = useId().replace(/[^\w-]/g, '')
  const hatch = `${id}-hatch`
  const faceClip = `${id}-face`
  const titleId = `${id}-title`
  const descriptionId = `${id}-description`
  const selectedIsland =
    selection?.kind === 'desk'
      ? floor.islands.find((island) => island.desks.some((desk) => desk.id === selection.id))
      : undefined
  const selectedDesk = selectedIsland?.desks.find((desk) => desk.id === selection?.id)
  const bounds = planBounds(floor)
  const interactive = Boolean(picking || children)
  return (
    <svg
      className="plan"
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      role={interactive ? 'group' : 'img'}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
    >
      <title id={titleId}>{interpolate(text.planTitle, { floor: floor.name })}</title>
      <desc id={descriptionId}>{planSummary(floor)}</desc>
      <defs>
        <pattern id={hatch} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line className="plan-hatch" x1={0} y1={0} x2={0} y2={8} />
        </pattern>
        <clipPath id={faceClip} clipPathUnits="objectBoundingBox">
          <circle cx={0.5} cy={0.5} r={0.5} />
        </clipPath>
      </defs>
      <g className="plan-drawing" aria-hidden={interactive || undefined}>
        <rect
          className="plan-wall"
          x={wall}
          y={wall}
          width={floor.width - wall * 2}
          height={floor.height - wall * 2}
          rx={4}
        />
        <Windows floor={floor} />
        {floor.zones.map((zone) => (
          <ZoneShape key={zone.id} zone={zone} hatch={hatch} />
        ))}
        {floor.rooms.map((room) => (
          <RoomShape
            key={room.id}
            room={room}
            selected={selection?.kind === 'room' && selection.id === room.id}
            status={picking?.rooms?.get(room.id)}
            faceClip={faceClip}
          />
        ))}
        {floor.islands.map((island) => {
          const top = Math.min(...island.desks.map((desk) => desk.y))
          const left = Math.min(...island.desks.map((desk) => desk.x))
          const chairsAbove = island.desks.some((desk) => desk.y === top && desk.chair === 'up')
          return (
            <g key={island.id}>
              {island.label && island.desks.length > 0 ? (
                <text className="plan-island" x={left} y={top - (chairsAbove ? 30 : 10)}>
                  {island.label}
                </text>
              ) : null}
              {island.desks.map((desk) => (
                <DeskShape
                  key={desk.id}
                  desk={desk}
                  selected={selectedDesk?.id === desk.id}
                  viewerId={picking?.viewerId}
                  titled={!picking}
                  faceClip={faceClip}
                />
              ))}
            </g>
          )
        })}
        {selectedIsland && selectedDesk ? (
          <SeatPill desk={selectedDesk} lastRowY={Math.max(...selectedIsland.desks.map((desk) => desk.y))} />
        ) : null}
      </g>
      {picking ? (
        <PickLayer
          floor={floor}
          selectedId={selectedDesk?.id ?? null}
          selectedRoomId={selection?.kind === 'room' ? selection.id : null}
          picking={picking}
        />
      ) : null}
      {children}
    </svg>
  )
}
