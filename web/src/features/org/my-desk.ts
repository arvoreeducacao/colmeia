import { isPresent } from '../../../../src/org/chart.js'
import type { SeatRefusal } from '../../../../src/org/my-desk.js'
import {
  deskOf,
  isReservedDesk,
  type MapDesk,
  type MapFloor,
  type OfficeMap,
  type SeatedPerson,
} from '../../../../src/org/office.js'
import { interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { messages } from './messages.js'

const text = messages.office.myDesk

export type OfficeViewer = { person: SeatedPerson; present: boolean }

export function officeViewer(session: Session, today: string): OfficeViewer {
  return {
    person: { id: session.person.id, name: session.person.name, teamName: null },
    present: isPresent(session.person, today),
  }
}

export type DeskStatus =
  | { kind: 'mine' }
  | { kind: 'free' }
  | { kind: 'taken'; person: SeatedPerson }
  | { kind: 'reserved'; note: string }
  | { kind: 'arriving' }

export function deskStatus(desk: MapDesk, viewerId: string | undefined): DeskStatus {
  if (desk.person && desk.person.id === viewerId) return { kind: 'mine' }
  if (desk.person) return { kind: 'taken', person: desk.person }
  if (desk.arriving) return { kind: 'arriving' }
  if (isReservedDesk(desk)) return { kind: 'reserved', note: desk.note?.trim() ?? '' }
  return { kind: 'free' }
}

export type DeskPlace = { floor: MapFloor; island: MapFloor['islands'][number]; desk: MapDesk }

export function findDeskPlace(map: OfficeMap, deskId: string): DeskPlace | undefined {
  for (const floor of map.floors) {
    for (const island of floor.islands) {
      const desk = island.desks.find((item) => item.id === deskId)
      if (desk) return { floor, island, desk }
    }
  }
  return undefined
}

export function myDeskPlace(map: OfficeMap, viewerId: string): DeskPlace | undefined {
  const desk = deskOf(map, viewerId)
  return desk ? findDeskPlace(map, desk.id) : undefined
}

export function moveViewer(map: OfficeMap, viewer: SeatedPerson, deskId: string | null): OfficeMap {
  const current = deskOf(map, viewer.id)
  if ((current?.id ?? null) === deskId) return map
  const card = current?.person ?? viewer
  let seated = map.seated
  const floors = map.floors.map((floor) => ({
    ...floor,
    islands: floor.islands.map((island) => ({
      ...island,
      desks: island.desks.map((desk) => {
        if (desk.id === deskId) {
          seated += desk.person ? 0 : 1
          return { ...desk, person: card, arriving: false }
        }
        if (desk.person?.id === viewer.id) {
          seated -= 1
          return { ...desk, person: null }
        }
        return desk
      }),
    })),
  }))
  return { ...map, floors, seated }
}

export type MyDeskOutcome =
  | { status: 'saved'; office: OfficeMap }
  | { status: SeatRefusal; office: OfficeMap | null }
  | { status: 'not_present' }
  | { status: 'failed' }

export type MyDeskNotice = {
  tone: 'success' | 'error'
  message: string
  undo?: { deskId: string | null }
  retry?: { deskId: string | null }
}

export type Settled = { map: OfficeMap; notice: MyDeskNotice; reload: boolean }

const refusalText: Record<SeatRefusal, string> = {
  desk_taken: text.refused.taken,
  desk_reserved: text.refused.reserved,
  unknown_desk: text.refused.gone,
}

export function settleChange({
  before,
  deskId,
  viewerId,
  outcome,
}: {
  before: OfficeMap
  deskId: string | null
  viewerId: string
  outcome: MyDeskOutcome
}): Settled {
  const previous = myDeskPlace(before, viewerId)
  const target = deskId ? findDeskPlace(before, deskId) : undefined
  const label = (target ?? previous)?.desk.label ?? ''
  if (outcome.status === 'saved') {
    const now = myDeskPlace(outcome.office, viewerId)
    const message = now
      ? interpolate(text.done.seated, { label: now.desk.label, floor: now.floor.name })
      : interpolate(text.done.left, { label: previous?.desk.label ?? label })
    return {
      map: outcome.office,
      notice: { tone: 'success', message, undo: { deskId: previous?.desk.id ?? null } },
      reload: false,
    }
  }
  if (outcome.status === 'not_present') {
    return { map: before, notice: { tone: 'error', message: text.notPresent }, reload: false }
  }
  if (outcome.status === 'failed') {
    return {
      map: before,
      notice: {
        tone: 'error',
        message: deskId ? text.failed.seat : text.failed.leave,
        retry: { deskId },
      },
      reload: false,
    }
  }
  return {
    map: outcome.office ?? before,
    notice: { tone: 'error', message: interpolate(refusalText[outcome.status], { label }) },
    reload: outcome.office === null,
  }
}

export type Direction = 'up' | 'down' | 'left' | 'right'

export const arrowDirections: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

const deskHeight = 32

function center(desk: MapDesk): { x: number; y: number } {
  return { x: desk.x + desk.width / 2, y: desk.y + deskHeight / 2 }
}

export function nearestDesk(
  desks: readonly MapDesk[],
  from: MapDesk,
  direction: Direction,
): MapDesk | undefined {
  const origin = center(from)
  let best: { desk: MapDesk; score: number } | undefined
  for (const desk of desks) {
    if (desk.id === from.id) continue
    const point = center(desk)
    const dx = point.x - origin.x
    const dy = point.y - origin.y
    const along = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx)
    if (along <= 0 || across > along * 2) continue
    const score = along + across * 3
    if (!best || score < best.score) best = { desk, score }
  }
  return best?.desk
}

export async function changeDesk({
  before,
  viewer,
  deskId,
  save,
  load,
  show,
}: {
  before: OfficeMap
  viewer: SeatedPerson
  deskId: string | null
  save: (deskId: string | null) => Promise<MyDeskOutcome>
  load: (signal: AbortSignal) => Promise<OfficeMap>
  show: (map: OfficeMap) => void
}): Promise<{ map: OfficeMap; notice: MyDeskNotice }> {
  show(moveViewer(before, viewer, deskId))
  const outcome = await save(deskId).catch((): MyDeskOutcome => ({ status: 'failed' }))
  const settled = settleChange({ before, deskId, viewerId: viewer.id, outcome })
  if (!settled.reload) return { map: settled.map, notice: settled.notice }
  const map = await load(new AbortController().signal).catch(() => settled.map)
  return { map, notice: settled.notice }
}
