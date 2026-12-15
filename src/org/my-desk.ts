import { z } from 'zod'
import type { Person } from '../core/types.js'
import { isPresent } from './chart.js'
import { isReservedDesk, officeMapSchema } from './office.js'
import type { OfficePlan, PlanDesk } from './plan.js'

export const myDeskRequestSchema = z.strictObject({ deskId: z.uuid().nullable() })
export type MyDeskRequest = z.infer<typeof myDeskRequestSchema>

export const seatRefusals = ['unknown_desk', 'desk_taken', 'desk_reserved'] as const
export type SeatRefusal = (typeof seatRefusals)[number]

export const myDeskAnswerSchema = z.object({ deskId: z.uuid().nullable(), office: officeMapSchema })
export type MyDeskAnswer = z.infer<typeof myDeskAnswerSchema>

export const myDeskRefusalSchema = z.object({ error: z.enum(seatRefusals), office: officeMapSchema })
export type MyDeskRefusal = z.infer<typeof myDeskRefusalSchema>

export type Occupant = 'present' | 'arriving' | 'gone'
export type OccupantOf = (personId: string) => Occupant

export function occupantsFrom(people: readonly Person[], today: string): OccupantOf {
  const kinds = new Map<string, Occupant>(
    people.map((person) => [
      person.id,
      person.status === 'offboarded' ? 'gone' : isPresent(person, today) ? 'present' : 'arriving',
    ]),
  )
  return (personId) => kinds.get(personId) ?? 'gone'
}

export type DeskTarget = Pick<PlanDesk, 'note' | 'personId'>
export type SeatDecision = SeatRefusal | 'unchanged' | 'move'

export function decideSeat(
  personId: string,
  target: DeskTarget | undefined,
  occupantOf: OccupantOf,
): SeatDecision {
  if (!target) return 'unknown_desk'
  if (target.personId === personId) return 'unchanged'
  if (target.personId) {
    const occupant = occupantOf(target.personId)
    if (occupant === 'present') return 'desk_taken'
    if (occupant === 'arriving') return 'desk_reserved'
  }
  if (isReservedDesk(target)) return 'desk_reserved'
  return 'move'
}

export function decideLeave(seated: boolean): SeatDecision {
  return seated ? 'move' : 'unchanged'
}

export function seatInPlan(plan: OfficePlan, personId: string, deskId: string | null): OfficePlan {
  return {
    ...plan,
    floors: plan.floors.map((floor) => ({
      ...floor,
      islands: floor.islands.map((island) => ({
        ...island,
        desks: island.desks.map((desk) => {
          if (desk.id === deskId) return { ...desk, personId }
          return desk.personId === personId ? { ...desk, personId: null } : desk
        }),
      })),
    })),
  }
}
