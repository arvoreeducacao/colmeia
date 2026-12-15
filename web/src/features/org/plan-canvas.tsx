import { type ButtonHTMLAttributes, type KeyboardEvent, type PointerEvent, useRef } from 'react'
import type { MapFloor } from '../../../../src/org/office.js'
import { deskSize, islandHeight, islandWidth, type PlanFloor } from '../../../../src/org/plan.js'
import { interpolate } from '../../i18n/format.js'
import { deskTitle, FloorPlan } from './floor-plan.js'
import { messages } from './messages.js'
import { snapTo } from './plan-edit.js'

const text = messages.planEditor

export type EditorSelection =
  | { kind: 'floor' }
  | { kind: 'island'; id: string }
  | { kind: 'desk'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'zone'; id: string }

type Movable = { kind: 'island' | 'room' | 'zone'; id: string; x: number; y: number }

type Drag = {
  item: Movable
  target: EditorSelection
  pointerX: number
  pointerY: number
  scale: number
  moved: boolean
}

const islandPad = { side: 22, top: 40, bottom: 22 }
const dragThreshold = 4
const keyStep = 10
const bigKeyStep = 50

function arrowDelta(event: KeyboardEvent): { dx: number; dy: number } | null {
  const step = event.shiftKey ? bigKeyStep : keyStep
  if (event.key === 'ArrowLeft') return { dx: -step, dy: 0 }
  if (event.key === 'ArrowRight') return { dx: step, dy: 0 }
  if (event.key === 'ArrowUp') return { dx: 0, dy: -step }
  if (event.key === 'ArrowDown') return { dx: 0, dy: step }
  return null
}

type Box = { x: number; y: number; width: number; height: number }

function Target({
  box,
  label,
  selected,
  className,
  ...events
}: {
  box: Box
  label: string
  selected: boolean
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'>) {
  return (
    <foreignObject x={box.x} y={box.y} width={box.width} height={box.height}>
      <button
        type="button"
        className={['plan-edit-target', className, selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
        aria-label={label}
        aria-pressed={selected}
        {...events}
      />
    </foreignObject>
  )
}

export function PlanCanvas({
  plan,
  floor,
  selection,
  onSelect,
  onBeginMove,
  onMove,
}: {
  plan: PlanFloor
  floor: MapFloor
  selection: EditorSelection
  onSelect: (selection: EditorSelection) => void
  onBeginMove: () => void
  onMove: (item: Movable) => void
}) {
  const drag = useRef<Drag | null>(null)

  const start = (event: PointerEvent<HTMLButtonElement>, item: Movable, target: EditorSelection) => {
    if (event.button !== 0) return
    const svg = event.currentTarget.closest('svg')
    const scale = svg?.getScreenCTM()?.a ?? 1
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { item, target, pointerX: event.clientX, pointerY: event.clientY, scale, moved: false }
  }

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current) return
    const dx = event.clientX - current.pointerX
    const dy = event.clientY - current.pointerY
    if (!current.moved) {
      if (Math.hypot(dx, dy) < dragThreshold) return
      current.moved = true
      onBeginMove()
      onSelect(current.item.kind === 'island' ? { kind: 'island', id: current.item.id } : current.target)
    }
    onMove({
      ...current.item,
      x: snapTo(current.item.x + dx / current.scale),
      y: snapTo(current.item.y + dy / current.scale),
    })
  }

  const end = () => {
    const current = drag.current
    drag.current = null
    if (current && !current.moved) onSelect(current.target)
  }

  const keys = (event: KeyboardEvent<HTMLButtonElement>, item: Movable | null, target: EditorSelection) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(target)
      return
    }
    const delta = item && target.kind !== 'desk' ? arrowDelta(event) : null
    if (!item || !delta) return
    event.preventDefault()
    onBeginMove()
    onSelect(target)
    onMove({ ...item, x: item.x + delta.dx, y: item.y + delta.dy })
  }

  const handlers = (item: Movable | null, target: EditorSelection) => ({
    onPointerDown: item ? (event: PointerEvent<HTMLButtonElement>) => start(event, item, target) : undefined,
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: () => {
      drag.current = null
    },
    onClick: item ? undefined : () => onSelect(target),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => keys(event, item, target),
  })

  const isSelected = (kind: EditorSelection['kind'], id: string) =>
    selection.kind === kind && 'id' in selection && selection.id === id

  return (
    <FloorPlan
      floor={floor}
      selection={selection.kind === 'desk' ? { kind: 'desk', id: selection.id } : null}
    >
      <g className="plan-edit">
        {plan.zones.map((zone) => (
          <Target
            key={zone.id}
            box={zone}
            label={zone.label || messages.office.zones[zone.kind]}
            selected={isSelected('zone', zone.id)}
            {...handlers({ kind: 'zone', id: zone.id, x: zone.x, y: zone.y }, { kind: 'zone', id: zone.id })}
          />
        ))}
        {plan.rooms.map((room) => (
          <Target
            key={room.id}
            box={room}
            label={room.name}
            selected={isSelected('room', room.id)}
            {...handlers({ kind: 'room', id: room.id, x: room.x, y: room.y }, { kind: 'room', id: room.id })}
          />
        ))}
        {plan.islands.map((island) => {
          const item: Movable = { kind: 'island', id: island.id, x: island.x, y: island.y }
          const mapIsland = floor.islands.find((candidate) => candidate.id === island.id)
          return (
            <g key={island.id}>
              <Target
                box={{
                  x: island.x - islandPad.side,
                  y: island.y - islandPad.top,
                  width: islandWidth(island) + islandPad.side * 2,
                  height: islandHeight(island) + islandPad.top + islandPad.bottom,
                }}
                className="plan-edit-island"
                label={island.label || text.unnamedIsland}
                selected={isSelected('island', island.id)}
                {...handlers(item, { kind: 'island', id: island.id })}
              />
              {(mapIsland?.desks ?? []).map((desk) => (
                <Target
                  key={desk.id}
                  box={{ x: desk.x, y: desk.y, width: desk.width, height: deskSize.height }}
                  className="plan-edit-desk"
                  label={deskTitle(desk)}
                  selected={isSelected('desk', desk.id)}
                  {...handlers(item, { kind: 'desk', id: desk.id })}
                />
              ))}
            </g>
          )
        })}
      </g>
    </FloorPlan>
  )
}

export function canvasLabel(floorName: string): string {
  return interpolate(text.canvas, { floor: floorName })
}
