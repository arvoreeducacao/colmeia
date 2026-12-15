import { Columns, Copy, PencilSimple, Plus, Rows, Trash, UserMinus } from '@phosphor-icons/react'
import {
  type ButtonHTMLAttributes,
  type ComponentType,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { MapFloor } from '../../../../src/org/office.js'
import {
  deskSize,
  islandHeight,
  islandWidth,
  maxIslandColumns,
  maxIslandRows,
  type PlanFloor,
  type PlanIsland,
  placeDesk,
} from '../../../../src/org/plan.js'
import { interpolate } from '../../i18n/format.js'
import { deskTitle, FloorPlan } from './floor-plan.js'
import { messages } from './messages.js'
import { type Direction, emptyCells, snapTo } from './plan-edit.js'
import { carriesPerson, readDraggedPerson } from './plan-people.js'

const text = messages.planEditor
const tools = text.canvasTools

export type EditorSelection =
  | { kind: 'floor' }
  | { kind: 'island'; id: string }
  | { kind: 'desk'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'zone'; id: string }

type Movable = { kind: 'island' | 'room' | 'zone'; id: string; x: number; y: number }
type Named = { kind: 'island' | 'room' | 'zone'; id: string }

type Drag = {
  item: Movable | null
  deskId: string | null
  target: EditorSelection
  pointerX: number
  pointerY: number
  scale: number
  moved: boolean
}

export type CanvasActions = {
  select: (selection: EditorSelection) => void
  beginMove: () => void
  move: (item: Movable) => void
  swapDesks: (fromId: string, toId: string) => void
  shiftDesk: (deskId: string, direction: Direction) => void
  assign: (deskId: string, personId: string) => void
  addDesk: (islandId: string, cell: { row: number; column: number }) => void
  release: (deskId: string) => void
  remove: (selection: EditorSelection) => void
  duplicate: (islandId: string) => void
  grow: (islandId: string, axis: 'row' | 'column') => void
  rename: (item: Named, value: string) => void
}

const islandPad = { side: 22, top: 40, bottom: 22 }
const dragThreshold = 4
const keyStep = 10
const bigKeyStep = 50
const toolSize = 32
const toolGap = 6

const directions: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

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

type Tool = {
  label: string
  icon: ComponentType<{ 'aria-hidden'?: boolean }>
  onClick: () => void
  disabled?: boolean
}

function Toolbar({
  anchor,
  floor,
  label,
  items,
  zoom,
}: {
  anchor: Box
  floor: PlanFloor
  label: string
  items: Tool[]
  zoom: number
}) {
  const pixelWidth = items.length * (toolSize + 4) + 10
  const pixelHeight = toolSize + 10
  const width = pixelWidth * zoom
  const height = pixelHeight * zoom
  const below = anchor.y + anchor.height + toolGap
  const y = below + height <= floor.height ? below : Math.max(0, anchor.y - height - toolGap)
  const x = Math.min(Math.max(0, anchor.x), Math.max(0, floor.width - width))
  return (
    <foreignObject x={x} y={y} width={width} height={height} className="plan-edit-toolbar">
      <div
        role="toolbar"
        aria-label={label}
        className="pln-tools"
        style={{ transform: `scale(${zoom})`, transformOrigin: '0 0' }}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            aria-label={item.label}
            title={item.label}
            disabled={item.disabled}
            onClick={item.onClick}
          >
            <item.icon aria-hidden={true} />
          </button>
        ))}
      </div>
    </foreignObject>
  )
}

function RenameField({
  box,
  value,
  label,
  zoom,
  onDone,
}: {
  box: Box
  value: string
  label: string
  zoom: number
  onDone: (value: string | null) => void
}) {
  const finished = useRef(false)
  const finish = (next: string | null) => {
    if (finished.current) return
    finished.current = true
    onDone(next)
  }
  const pixelWidth = Math.max(180, box.width / zoom)
  const pixelHeight = 30
  return (
    <foreignObject x={box.x} y={box.y} width={pixelWidth * zoom} height={pixelHeight * zoom}>
      <input
        className="pln-rename"
        aria-label={label}
        defaultValue={value}
        maxLength={60}
        style={{
          width: pixelWidth,
          height: pixelHeight,
          transform: `scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        ref={(node) => node?.focus()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(event.currentTarget.value)
          if (event.key === 'Escape') finish(null)
        }}
        onBlur={(event) => finish(event.currentTarget.value)}
      />
    </foreignObject>
  )
}

function islandBox(island: PlanIsland): Box {
  return {
    x: island.x - islandPad.side,
    y: island.y - islandPad.top,
    width: islandWidth(island) + islandPad.side * 2,
    height: islandHeight(island) + islandPad.top + islandPad.bottom,
  }
}

export function deskAt(clientX: number, clientY: number, skip: string | null): string | null {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null
  for (const element of document.elementsFromPoint(clientX, clientY)) {
    const id = element instanceof HTMLElement ? element.dataset.deskId : undefined
    if (id && id !== skip) return id
  }
  return null
}

export function PlanCanvas({
  plan,
  floor,
  selection,
  preview = false,
  actions,
}: {
  plan: PlanFloor
  floor: MapFloor
  selection: EditorSelection
  preview?: boolean
  actions: CanvasActions
}) {
  const drag = useRef<Drag | null>(null)
  const [renaming, setRenaming] = useState<Named | null>(null)
  const [dropDeskId, setDropDeskId] = useState<string | null>(null)
  const [draggingDeskId, setDraggingDeskId] = useState<string | null>(null)
  const layer = useRef<SVGGElement>(null)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const svg = layer.current?.ownerSVGElement
    if (preview || !svg) return
    const measure = () => {
      const next = svg.getScreenCTM()?.a
      if (next) setScale(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [preview])

  if (preview) return <FloorPlan floor={floor} selection={null} />

  const zoom = Math.min(Math.max(1 / scale, 1), 3)

  const start = (
    event: PointerEvent<HTMLButtonElement>,
    item: Movable | null,
    deskId: string | null,
    target: EditorSelection,
  ) => {
    if (event.button !== 0) return
    const svg = event.currentTarget.closest('svg')
    const scale = svg?.getScreenCTM()?.a ?? 1
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = {
      item,
      deskId,
      target,
      pointerX: event.clientX,
      pointerY: event.clientY,
      scale,
      moved: false,
    }
  }

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current) return
    const dx = event.clientX - current.pointerX
    const dy = event.clientY - current.pointerY
    if (!current.moved) {
      if (Math.hypot(dx, dy) < dragThreshold) return
      current.moved = true
      actions.select(current.target)
      if (current.deskId) setDraggingDeskId(current.deskId)
      else actions.beginMove()
    }
    if (current.deskId) {
      setDropDeskId(deskAt(event.clientX, event.clientY, current.deskId))
      return
    }
    if (!current.item) return
    actions.move({
      ...current.item,
      x: snapTo(current.item.x + dx / current.scale),
      y: snapTo(current.item.y + dy / current.scale),
    })
  }

  const end = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    drag.current = null
    setDraggingDeskId(null)
    setDropDeskId(null)
    if (!current) return
    if (!current.moved) {
      actions.select(current.target)
      return
    }
    if (current.deskId) {
      const to = deskAt(event.clientX, event.clientY, current.deskId)
      if (to) {
        actions.swapDesks(current.deskId, to)
        actions.select({ kind: 'desk', id: to })
      }
    }
  }

  const keys = (event: KeyboardEvent<HTMLButtonElement>, item: Movable | null, target: EditorSelection) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      actions.select(target)
      return
    }
    if (event.key === 'F2' && target.kind !== 'floor' && target.kind !== 'desk') {
      event.preventDefault()
      setRenaming({ kind: target.kind, id: target.id })
      return
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && target.kind !== 'floor') {
      event.preventDefault()
      actions.remove(target)
      return
    }
    if (target.kind === 'desk') {
      const direction = directions[event.key]
      if (!direction) return
      event.preventDefault()
      actions.shiftDesk(target.id, direction)
      return
    }
    const delta = item ? arrowDelta(event) : null
    if (!item || !delta) return
    event.preventDefault()
    actions.beginMove()
    actions.select(target)
    actions.move({ ...item, x: item.x + delta.dx, y: item.y + delta.dy })
  }

  const handlers = (item: Movable | null, deskId: string | null, target: EditorSelection) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => start(event, item, deskId, target),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: () => {
      drag.current = null
      setDraggingDeskId(null)
      setDropDeskId(null)
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => keys(event, item, target),
    onDoubleClick:
      target.kind === 'floor' || target.kind === 'desk'
        ? undefined
        : () => setRenaming({ kind: target.kind, id: target.id }),
  })

  const isSelected = (kind: EditorSelection['kind'], id: string) =>
    selection.kind === kind && 'id' in selection && selection.id === id

  const selectedIsland = plan.islands.find(
    (island) =>
      isSelected('island', island.id) ||
      (selection.kind === 'desk' && island.desks.some((desk) => desk.id === selection.id)),
  )

  const commitRename = (value: string | null) => {
    const item = renaming
    setRenaming(null)
    if (item && value !== null) actions.rename(item, value.trim())
  }

  const toolbar = () => {
    if (selection.kind === 'island') {
      const island = plan.islands.find((item) => item.id === selection.id)
      if (!island) return null
      return (
        <Toolbar
          anchor={islandBox(island)}
          floor={plan}
          zoom={zoom}
          label={tools.islandLabel}
          items={[
            {
              label: tools.rename,
              icon: PencilSimple,
              onClick: () => setRenaming({ kind: 'island', id: island.id }),
            },
            { label: tools.duplicate, icon: Copy, onClick: () => actions.duplicate(island.id) },
            {
              label: tools.addRow,
              icon: Rows,
              onClick: () => actions.grow(island.id, 'row'),
              disabled: island.rows >= maxIslandRows,
            },
            {
              label: tools.addColumn,
              icon: Columns,
              onClick: () => actions.grow(island.id, 'column'),
              disabled: island.columns >= maxIslandColumns,
            },
            { label: tools.removeIsland, icon: Trash, onClick: () => actions.remove(selection) },
          ]}
        />
      )
    }
    if (selection.kind === 'desk') {
      const desk = floor.islands.flatMap((island) => island.desks).find((item) => item.id === selection.id)
      if (!desk) return null
      return (
        <Toolbar
          anchor={{ x: desk.x, y: desk.y, width: desk.width, height: deskSize.height }}
          floor={plan}
          zoom={zoom}
          label={tools.deskLabel}
          items={[
            ...(desk.person
              ? [{ label: tools.release, icon: UserMinus, onClick: () => actions.release(desk.id) }]
              : []),
            { label: tools.removeDesk, icon: Trash, onClick: () => actions.remove(selection) },
          ]}
        />
      )
    }
    if (selection.kind === 'zone' || selection.kind === 'room') {
      const box =
        selection.kind === 'zone'
          ? plan.zones.find((zone) => zone.id === selection.id)
          : plan.rooms.find((room) => room.id === selection.id)
      if (!box) return null
      return (
        <Toolbar
          anchor={box}
          floor={plan}
          zoom={zoom}
          label={tools.areaLabel}
          items={[
            {
              label: tools.rename,
              icon: PencilSimple,
              onClick: () => setRenaming({ kind: selection.kind, id: box.id }),
            },
            { label: tools.removeArea, icon: Trash, onClick: () => actions.remove(selection) },
          ]}
        />
      )
    }
    return null
  }

  const renameField = () => {
    if (!renaming) return null
    if (renaming.kind === 'island') {
      const island = plan.islands.find((item) => item.id === renaming.id)
      if (!island) return null
      return (
        <RenameField
          box={{
            x: island.x - 4,
            y: island.y - islandPad.top,
            width: Math.max(180, islandWidth(island) + 8),
            height: 28,
          }}
          value={island.label}
          label={tools.renameIsland}
          zoom={zoom}
          onDone={commitRename}
        />
      )
    }
    const box =
      renaming.kind === 'zone'
        ? plan.zones.find((zone) => zone.id === renaming.id)
        : plan.rooms.find((room) => room.id === renaming.id)
    if (!box) return null
    const value = 'name' in box ? box.name : (box.label ?? '')
    return (
      <RenameField
        box={{ x: box.x + 4, y: box.y + 4, width: Math.max(160, box.width - 8), height: 28 }}
        value={value}
        label={renaming.kind === 'zone' ? tools.renameArea : tools.renameRoom}
        zoom={zoom}
        onDone={commitRename}
      />
    )
  }

  return (
    <FloorPlan
      floor={floor}
      selection={selection.kind === 'desk' ? { kind: 'desk', id: selection.id } : null}
    >
      <g className="plan-edit" ref={layer}>
        {plan.zones.map((zone) => (
          <Target
            key={zone.id}
            box={zone}
            label={zone.label || messages.office.zones[zone.kind]}
            selected={isSelected('zone', zone.id)}
            {...handlers({ kind: 'zone', id: zone.id, x: zone.x, y: zone.y }, null, {
              kind: 'zone',
              id: zone.id,
            })}
          />
        ))}
        {plan.rooms.map((room) => (
          <Target
            key={room.id}
            box={room}
            label={room.name}
            selected={isSelected('room', room.id)}
            {...handlers({ kind: 'room', id: room.id, x: room.x, y: room.y }, null, {
              kind: 'room',
              id: room.id,
            })}
          />
        ))}
        {plan.islands.map((island) => {
          const item: Movable = { kind: 'island', id: island.id, x: island.x, y: island.y }
          const mapIsland = floor.islands.find((candidate) => candidate.id === island.id)
          return (
            <g key={island.id}>
              <Target
                box={islandBox(island)}
                className="plan-edit-island"
                label={island.label || text.unnamedIsland}
                selected={isSelected('island', island.id)}
                {...handlers(item, null, { kind: 'island', id: island.id })}
              />
              {(mapIsland?.desks ?? []).map((desk) => (
                <Target
                  key={desk.id}
                  box={{ x: desk.x, y: desk.y, width: desk.width, height: deskSize.height }}
                  className={[
                    'plan-edit-desk',
                    dropDeskId === desk.id ? 'is-drop' : '',
                    draggingDeskId === desk.id ? 'is-dragging' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  label={deskTitle(desk)}
                  selected={isSelected('desk', desk.id)}
                  data-desk-id={desk.id}
                  onDragOver={(event) => {
                    if (!carriesPerson(event)) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    setDropDeskId(desk.id)
                  }}
                  onDragLeave={() => setDropDeskId((current) => (current === desk.id ? null : current))}
                  onDrop={(event) => {
                    const personId = readDraggedPerson(event)
                    setDropDeskId(null)
                    if (!personId) return
                    event.preventDefault()
                    actions.assign(desk.id, personId)
                    actions.select({ kind: 'desk', id: desk.id })
                  }}
                  {...handlers(null, desk.id, { kind: 'desk', id: desk.id })}
                />
              ))}
            </g>
          )
        })}
        {selectedIsland
          ? emptyCells(selectedIsland).map((cell) => {
              const place = placeDesk(selectedIsland, cell)
              return (
                <foreignObject
                  key={`${cell.row}:${cell.column}`}
                  x={place.x}
                  y={place.y}
                  width={place.width}
                  height={deskSize.height}
                >
                  <button
                    type="button"
                    className="plan-edit-ghost"
                    aria-label={tools.addDesk}
                    title={tools.addDesk}
                    onClick={() => actions.addDesk(selectedIsland.id, cell)}
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </foreignObject>
              )
            })
          : null}
        {renaming ? null : toolbar()}
        {renameField()}
      </g>
    </FloorPlan>
  )
}

export function canvasLabel(floorName: string): string {
  return interpolate(text.canvas, { floor: floorName })
}
