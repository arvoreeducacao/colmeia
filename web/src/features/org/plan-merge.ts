import {
  findPlanProblems,
  type OfficePlan,
  type PlanDesk,
  type PlanIsland,
} from '../../../../src/org/plan.js'

export type SeatDrift = { deskId: string; personId: string | null }

export type SeatMerge = { status: 'merged'; seats: SeatDrift[]; plan: OfficePlan } | { status: 'conflict' }

type DeskPlace = { desk: PlanDesk; island: PlanIsland }

function places(plan: OfficePlan): Map<string, DeskPlace> {
  const found = new Map<string, DeskPlace>()
  for (const floor of plan.floors) {
    for (const island of floor.islands) {
      for (const desk of island.desks) found.set(desk.id, { desk, island })
    }
  }
  return found
}

function withoutSeats(plan: OfficePlan): string {
  return JSON.stringify(
    plan.floors.map((floor) => ({
      ...floor,
      islands: floor.islands.map((island) => ({
        ...island,
        desks: island.desks.map((desk) => ({ ...desk, personId: null })),
      })),
    })),
  )
}

function islandShape(island: PlanIsland): string {
  return JSON.stringify({
    rows: island.rows,
    columns: island.columns,
    headDesk: island.headDesk,
    desks: island.desks.map((desk) => [desk.id, desk.row, desk.column]),
  })
}

function sameDesk(left: PlanDesk, right: PlanDesk): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function seatChanges(from: Map<string, DeskPlace>, to: Map<string, DeskPlace>): SeatDrift[] {
  const changes: SeatDrift[] = []
  for (const [deskId, before] of from) {
    const after = to.get(deskId)
    const personId = after ? after.desk.personId : null
    if (before.desk.personId !== personId) changes.push({ deskId, personId })
  }
  for (const [deskId, after] of to) {
    if (!from.has(deskId) && after.desk.personId) changes.push({ deskId, personId: after.desk.personId })
  }
  return changes
}

function peopleIn(changes: SeatDrift[], ...sides: Map<string, DeskPlace>[]): Set<string> {
  const people = new Set<string>()
  for (const change of changes) {
    if (change.personId) people.add(change.personId)
    for (const side of sides) {
      const personId = side.get(change.deskId)?.desk.personId
      if (personId) people.add(personId)
    }
  }
  return people
}

export function applySeats(plan: OfficePlan, seats: SeatDrift[]): OfficePlan {
  if (seats.length === 0) return plan
  const byDesk = new Map(seats.map((seat) => [seat.deskId, seat.personId]))
  return {
    ...plan,
    floors: plan.floors.map((floor) => ({
      ...floor,
      islands: floor.islands.map((island) =>
        island.desks.some((desk) => byDesk.has(desk.id))
          ? {
              ...island,
              desks: island.desks.map((desk) =>
                byDesk.has(desk.id) ? { ...desk, personId: byDesk.get(desk.id) ?? null } : desk,
              ),
            }
          : island,
      ),
    })),
  }
}

export function mergeSeatDrift({
  base,
  local,
  remote,
}: {
  base: OfficePlan
  local: OfficePlan
  remote: OfficePlan
}): SeatMerge {
  if (withoutSeats(base) !== withoutSeats(remote)) return { status: 'conflict' }
  const baseDesks = places(base)
  const localDesks = places(local)
  const remoteDesks = places(remote)
  const seats = seatChanges(baseDesks, remoteDesks)
  const mine = seatChanges(baseDesks, localDesks)
  for (const seat of seats) {
    const before = baseDesks.get(seat.deskId)
    const now = localDesks.get(seat.deskId)
    if (!before || !now) return { status: 'conflict' }
    if (!sameDesk(before.desk, now.desk)) return { status: 'conflict' }
    if (islandShape(before.island) !== islandShape(now.island)) return { status: 'conflict' }
  }
  const theirPeople = peopleIn(seats, baseDesks, remoteDesks)
  for (const person of peopleIn(mine, baseDesks, localDesks)) {
    if (theirPeople.has(person)) return { status: 'conflict' }
  }
  const plan = { ...applySeats(local, seats), revision: remote.revision }
  if (findPlanProblems(plan).length > 0) return { status: 'conflict' }
  return { status: 'merged', seats, plan }
}
