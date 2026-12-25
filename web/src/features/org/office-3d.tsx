import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsOutLineHorizontal,
  Minus,
  Plus,
} from '@phosphor-icons/react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import type { MapFloor, Room } from '../../../../src/org/office.js'
import { interpolate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { type DeskPicking, deskTitle, planSummary, roomDetails } from './floor-plan.js'
import { messages } from './messages.js'
import { officeModel, type SceneLabel, sceneLabel } from './office-scene.js'
import type { OfficeSelection } from './office-search.js'
import { type FaceSpot, type Highlight, OfficeStage, type Projected } from './office-stage.js'
import { zoomStep } from './plan-viewport.js'
import { roomStatusText } from './room-agenda.js'

const text = messages.office.scene
const zoomText = messages.office.zoom
const dragReach = 5
const turnStep = Math.PI / 4
const keyTurn = Math.PI / 12
const namesFrom = 0.95
const facesFrom = 0.46
const faceSize = 22
const nameLetter = 6.2
const nameHeight = 16

type Size = { width: number; height: number }
export type LabelBox = { left: number; right: number; top: number; bottom: number }

export function labelBox(spot: { x: number; y: number }, size: Size | undefined): LabelBox {
  const { width, height } = size ?? { width: 0, height: 0 }
  return { left: spot.x - width / 2, right: spot.x + width / 2, top: spot.y - height, bottom: spot.y }
}

export function overlaps(a: LabelBox, b: LabelBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

const slides = [0, -0.7, 0.7]

export function clearOf(
  spot: { x: number; y: number },
  size: Size | undefined,
  faces: readonly LabelBox[],
  frame = Number.POSITIVE_INFINITY,
  reach = Number.POSITIVE_INFINITY,
): { x: number; y: number } {
  const options = slides.map((slide) => ({ x: spot.x + slide * (size?.width ?? 0), y: spot.y }))
  const free = options.find((option) => {
    const box = labelBox(option, size)
    if (Math.abs(option.x - spot.x) > reach) return false
    const inside = frame === Number.POSITIVE_INFINITY || (box.left >= 0 && box.right <= frame)
    return inside && !faces.some((face) => overlaps(box, face))
  })
  return free ?? { x: spot.x, y: spot.y }
}

type Tip = { text: string; x: number; y: number }

export function roomAt(rooms: readonly Room[], spot: { x: number; y: number } | null): Room | undefined {
  if (!spot) return undefined
  return rooms.find(
    (room) =>
      spot.x >= room.x && spot.x <= room.x + room.width && spot.y >= room.y && spot.y <= room.y + room.height,
  )
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function selectedArea(
  floor: MapFloor,
  selection: OfficeSelection | null,
  seats: ReturnType<typeof officeModel>['seats'],
): Highlight {
  if (selection?.kind === 'room') {
    const room = floor.rooms.find((candidate) => candidate.id === selection.id)
    if (!room) return null
    return {
      x: room.x + room.width / 2,
      y: room.y + room.height / 2,
      width: room.width,
      depth: room.height,
      height: 86,
    }
  }
  const seat = seats.find((candidate) => candidate.deskId === selection?.id)
  return seat ? { x: seat.x, y: seat.y, width: seat.width + 6, depth: seat.depth + 12, height: 1.4 } : null
}

function Label({
  label,
  selected,
  holder,
}: {
  label: SceneLabel
  selected: boolean
  holder?: { id: string; name: string }
}) {
  if (label.kind === 'person')
    return (
      <span className={`o3-person${label.mine ? ' is-mine' : ''}${selected ? ' is-selected' : ''}`}>
        <Avatar name={label.text} personId={label.personId} size="sm" />
        <span className="o3-name">{label.detail}</span>
      </span>
    )
  return (
    <span className={`o3-${label.kind}${holder ? ' is-held' : ''}${selected ? ' is-selected' : ''}`}>
      {holder ? <Avatar name={holder.name} personId={holder.id} size="sm" /> : null}
      {label.text}
      {label.kind === 'room' ? <small>{label.detail}</small> : null}
    </span>
  )
}

export default function Office3D({
  floor,
  selection,
  picking,
  overlay,
  onUnavailable,
}: {
  floor: MapFloor
  selection: OfficeSelection | null
  picking: DeskPicking
  overlay?: ReactNode
  onUnavailable: () => void
}) {
  const host = useRef<HTMLElement>(null)
  const stage = useRef<OfficeStage | null>(null)
  const nodes = useRef(new Map<string, HTMLSpanElement>())
  const labels = useRef<SceneLabel[]>([])
  const sizes = useRef(new Map<string, Size>())
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const chosenHere = useRef<string | null>(null)
  const lost = useRef(onUnavailable)
  const [tip, setTip] = useState<Tip | null>(null)
  const { viewerId, rooms } = picking
  const holderOf = (roomId: string) => rooms?.get(roomId)?.holder?.person
  const model = useMemo(() => officeModel(floor, viewerId), [floor, viewerId])
  const free =
    selection?.kind === 'desk' ? model.seats.find((seat) => seat.deskId === selection.id) : undefined
  const pinned = free && !model.labels.some((label) => label.deskId === free.deskId) ? free : undefined
  const shown = useMemo<SceneLabel[]>(
    () =>
      pinned
        ? [
            {
              key: `pin-${pinned.deskId}`,
              kind: 'desk',
              text: interpolate(messages.office.desk, { label: pinned.label }),
              x: pinned.x,
              y: pinned.y,
              height: 62,
            },
            ...model.labels,
          ]
        : model.labels,
    [model, pinned],
  )
  const area = useMemo(() => selectedArea(floor, selection, model.seats), [floor, selection, model])

  useEffect(() => {
    lost.current = onUnavailable
  }, [onUnavailable])

  useEffect(() => {
    const element = host.current
    if (!element) return
    let next: OfficeStage
    const place = () => {
      const active = stage.current
      if (!active) return
      const scale = active.pixelsPerPlan()
      element.classList.toggle('is-near', scale > namesFrom)
      element.classList.toggle('is-far', scale < facesFrom)
      const placed: LabelBox[] = []
      const faces: LabelBox[] = []
      const put = (key: string, node: HTMLElement, spot: Projected, lift: number) => {
        node.style.visibility = 'visible'
        node.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`
        node.style.zIndex = String(Math.round((1 - spot.depth) * 100000) + lift)
        return labelBox(spot, sizes.current.get(key))
      }
      const people = labels.current
        .filter((label) => label.kind === 'person')
        .map((label) => ({ label, spot: active.project(label) }))
        .sort((a, b) => a.spot.depth - b.spot.depth)
      const names = labels.current.filter((label) => label.kind !== 'person')
      for (const { label, spot } of people) {
        const node = nodes.current.get(label.key)
        if (!node) continue
        node.style.visibility = 'hidden'
        if (!spot.visible) continue
        put(label.key, node, spot, 200000)
        if (scale >= facesFrom || label.mine)
          faces.push(labelBox(spot, { width: faceSize, height: faceSize }))
      }
      if (scale > namesFrom) {
        const called: LabelBox[] = []
        for (const { label, spot } of people) {
          const node = nodes.current.get(label.key)
          if (!node || !spot.visible) continue
          const name = labelBox(
            { x: spot.x, y: spot.y - faceSize },
            { width: (label.detail?.length ?? 0) * nameLetter + 10, height: nameHeight },
          )
          const crowded = [...called, ...faces].some((other) => overlaps(name, other))
          node.classList.toggle('is-crowded', crowded)
          if (!crowded) called.push(name)
        }
      }
      for (const label of names) {
        const node = nodes.current.get(label.key)
        if (!node) continue
        const spot = active.project(label)
        const size = sizes.current.get(label.key)
        const slid =
          label.kind === 'island'
            ? clearOf(spot, size, faces, active.frameWidth(), (label.lean?.x ?? 0) * scale)
            : spot
        const box = labelBox(slid, size)
        node.style.visibility = 'hidden'
        if (!spot.visible || placed.some((other) => overlaps(box, other))) continue
        placed.push(put(label.key, node, { ...spot, ...slid }, 0))
      }
    }
    try {
      next = new OfficeStage({
        host: element,
        still: reducedMotion(),
        onFrame: place,
        onLost: () => lost.current(),
      })
    } catch {
      lost.current()
      return
    }
    stage.current = next
    const theme = new MutationObserver(() => next.paint())
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      theme.disconnect()
      stage.current = null
      next.dispose()
    }
  }, [])

  useEffect(() => {
    stage.current?.show(model)
  }, [model])

  useEffect(() => {
    void rooms
    labels.current = shown
    sizes.current.clear()
    for (const label of shown) {
      const inner = nodes.current.get(label.key)?.firstElementChild
      if (inner instanceof HTMLElement)
        sizes.current.set(label.key, { width: inner.offsetWidth, height: inner.offsetHeight })
    }
    stage.current?.invalidate()
  }, [shown, rooms])

  useEffect(() => {
    const active = stage.current
    if (!active) return
    active.highlight(area)
    if (!area || (selection && chosenHere.current === selection.id)) return
    active.focus(area, selection?.kind === 'room' ? Math.max(area.width, area.depth) * 1.1 : 190)
  }, [area, selection])

  const faces = useMemo<FaceSpot[]>(
    () =>
      model.labels.flatMap(({ deskId, x, y, height }) =>
        deskId ? [{ deskId, x, y, height: height + 6 }] : [],
      ),
    [model],
  )
  const desks = useMemo(
    () => new Map(floor.islands.flatMap((island) => island.desks.map((desk) => [desk.id, desk]))),
    [floor],
  )

  const local = (event: PointerEvent<HTMLElement>) => {
    const frame = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - frame.left, y: event.clientY - frame.top }
  }
  const deskUnder = (event: PointerEvent<HTMLElement>) => stage.current?.pick(local(event), faces) ?? null

  const roomUnder = (event: PointerEvent<HTMLElement>) =>
    picking.onPickRoom ? roomAt(floor.rooms, stage.current?.ground(local(event)) ?? null) : undefined
  const tipOf = (deskId: string | null, room: Room | undefined) => {
    const desk = deskId ? desks.get(deskId) : undefined
    if (desk) return deskTitle(desk, viewerId)
    if (!room) return null
    const status = picking.rooms?.get(room.id)
    return [room.name, status ? roomStatusText(status) : roomDetails(room)].join(' · ')
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = press.current
    if (start) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > dragReach) start.moved = true
      if (start.moved) setTip(null)
      return
    }
    if (event.pointerType === 'touch') return
    const deskId = deskUnder(event)
    const title = tipOf(deskId, deskId ? undefined : roomUnder(event))
    event.currentTarget.style.cursor = title ? 'pointer' : ''
    setTip(title ? { text: title, x: event.clientX, y: event.clientY - 6 } : null)
  }

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = press.current
    press.current = null
    if (!start || start.moved || event.button !== 0) return
    const deskId = deskUnder(event)
    const room = deskId ? undefined : roomUnder(event)
    chosenHere.current = deskId ?? room?.id ?? null
    if (room) picking.onPickRoom?.(room.id)
    else picking.onPick(deskId)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const active = stage.current
    if (!active || event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey)
      return
    if (event.key === 'ArrowLeft') active.turnBy({ azimuth: -keyTurn, polar: 0 })
    else if (event.key === 'ArrowRight') active.turnBy({ azimuth: keyTurn, polar: 0 })
    else if (event.key === 'ArrowUp') active.turnBy({ azimuth: 0, polar: -keyTurn / 2 })
    else if (event.key === 'ArrowDown') active.turnBy({ azimuth: 0, polar: keyTurn / 2 })
    else if (event.key === '+' || event.key === '=') active.zoomBy(zoomStep)
    else if (event.key === '-') active.zoomBy(1 / zoomStep)
    else if (event.key === '0') active.fit()
    else if (event.key === 'Escape' && selection) picking.onPick(null)
    else return
    event.preventDefault()
  }

  return (
    <div className="plan-viewport office-3d-frame">
      <section
        ref={host}
        className="office-3d"
        aria-label={`${sceneLabel(floor)}. ${planSummary(floor)}. ${text.keys}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scene must take keyboard focus to turn and zoom
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDownCapture={(event) => {
          press.current = { x: event.clientX, y: event.clientY, moved: false }
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          press.current = null
        }}
        onPointerLeave={() => setTip(null)}
      >
        <div className="o3-labels" aria-hidden="true">
          {shown.map((label) => (
            <span
              key={label.key}
              className="o3-label"
              ref={(node) => {
                if (node) nodes.current.set(label.key, node)
                else nodes.current.delete(label.key)
              }}
            >
              <Label
                label={label}
                holder={label.roomId ? holderOf(label.roomId) : undefined}
                selected={
                  selection !== null && (label.deskId === selection.id || label.roomId === selection.id)
                }
              />
            </span>
          ))}
        </div>
      </section>
      {overlay}
      <fieldset className="plan-zoom-tools">
        <legend className="e-visually-hidden">{text.tools}</legend>
        <button
          type="button"
          aria-label={text.turnLeft}
          title={text.turnLeft}
          onClick={() => stage.current?.turnBy({ azimuth: -turnStep, polar: 0 })}
        >
          <ArrowCounterClockwise aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={text.turnRight}
          title={text.turnRight}
          onClick={() => stage.current?.turnBy({ azimuth: turnStep, polar: 0 })}
        >
          <ArrowClockwise aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={zoomText.out}
          title={zoomText.out}
          onClick={() => stage.current?.zoomBy(1 / zoomStep)}
        >
          <Minus aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={zoomText.in}
          title={zoomText.in}
          onClick={() => stage.current?.zoomBy(zoomStep)}
        >
          <Plus aria-hidden="true" />
        </button>
        <button type="button" aria-label={text.fit} title={text.fit} onClick={() => stage.current?.fit()}>
          <ArrowsOutLineHorizontal aria-hidden="true" />
        </button>
      </fieldset>
      {tip
        ? createPortal(
            <div className="plan-tip" style={{ left: tip.x, top: tip.y }}>
              {tip.text}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
