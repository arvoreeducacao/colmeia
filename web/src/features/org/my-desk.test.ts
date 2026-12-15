import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { seatInPlan } from '../../../../src/org/my-desk.js'
import { buildOfficeMap, type OfficeMap } from '../../../../src/org/office.js'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { layoutPlan, type OfficePlan } from '../../../../src/org/plan.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { deskName, deskTitle } from './floor-plan.js'
import {
  changeDesk,
  deskStatus,
  findDeskPlace,
  type MyDeskOutcome,
  moveViewer,
  myDeskPlace,
  nearestDesk,
  officeViewer,
  settleChange,
} from './my-desk.js'
import { findSeat, floorStats, searchOffice } from './office-search.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string
const officeOf = (plan: OfficePlan): OfficeMap =>
  buildOfficeMap({ ...layoutPlan(plan), ...exampleOrg, today })
const map = officeOf(exampleOfficePlan)
const marta = { id: id('marta'), name: 'Marta Quintela', teamName: 'Gente e DP' }
const desk = (office: OfficeMap, floor: number, number: number) => {
  const place = findDeskPlace(office, exampleDeskId(floor, number))
  if (!place) throw new Error('desk not found')
  return place.desk
}

describe('the viewer', () => {
  it('comes from the session and is present from the first day', () => {
    expect(officeViewer(fixtureSession, today)).toEqual({
      person: { id: fixtureSession.person.id, name: 'Marta Quintela', teamName: null },
      present: true,
    })
    const early = {
      ...fixtureSession,
      person: { ...fixtureSession.person, status: 'onboarding' as const, startDate: '2027-01-04' },
    }
    expect(officeViewer(early, today).present).toBe(false)
  })
})

describe('desk state', () => {
  it('tells mine, free, taken, reserved and kept desks apart', () => {
    expect(deskStatus(desk(map, 4, 25), marta.id)).toEqual({ kind: 'mine' })
    expect(deskStatus(desk(map, 4, 7), marta.id)).toEqual({ kind: 'free' })
    expect(deskStatus(desk(map, 4, 26), marta.id)).toMatchObject({
      kind: 'taken',
      person: { name: 'Joana Prates' },
    })
    expect(deskStatus(desk(map, 4, 30), marta.id)).toEqual({ kind: 'reserved', note: 'Visitantes' })
    expect(deskStatus(desk(map, 4, 18), marta.id)).toEqual({ kind: 'arriving' })
    expect(deskStatus(desk(map, 4, 34), marta.id)).toEqual({ kind: 'free' })
  })

  it('names each desk for screen readers and explains a reserved desk on hover', () => {
    expect(deskName(desk(map, 4, 30), marta.id)).toBe(
      'Mesa 30, reservada: Visitantes. Não fica livre para escolher',
    )
    expect(deskTitle(desk(map, 4, 30), marta.id)).toBe('Mesa 30 · reservada: Visitantes')
    expect(deskTitle(desk(map, 4, 18), marta.id)).toBe('Mesa 18 · guardada para quem está chegando')
    expect(deskTitle(desk(map, 4, 25), marta.id)).toBe('Mesa 25 · sua mesa')
    expect(deskTitle(desk(map, 4, 25))).toBe('Mesa 25 · Marta Quintela')
  })
})

describe('moving the viewer on the map right away', () => {
  it('seats the viewer at the new desk, frees the old one and keeps the count', () => {
    const next = moveViewer(map, marta, exampleDeskId(4, 7))
    expect(myDeskPlace(next, marta.id)?.desk.id).toBe(exampleDeskId(4, 7))
    expect(desk(next, 4, 25).person).toBeNull()
    expect(next.seated).toBe(map.seated)
    const counts = (office: OfficeMap) => office.floors.map(floorStats)
    expect(counts(next)).toEqual(counts(map))
  })

  it('lets the search find the viewer at the new desk at once', () => {
    const next = moveViewer(map, marta, exampleDeskId(3, 5))
    const [found] = searchOffice(next, 'quintela')
    expect(found?.kind === 'person' ? found.desk.label : null).toBe('5')
    expect(found?.floor.name).toBe('3º andar')
  })

  it('takes a viewer without a desk in and out of the count', () => {
    const newcomer = { id: id('murilo'), name: 'Murilo Dantas', teamName: null }
    const seated = moveViewer(map, newcomer, exampleDeskId(4, 7))
    expect(seated.seated).toBe(map.seated + 1)
    expect(moveViewer(seated, newcomer, null).seated).toBe(map.seated)
    expect(moveViewer(map, marta, exampleDeskId(4, 25))).toBe(map)
  })
})

describe('settling a desk change', () => {
  const settle = (deskId: string | null, outcome: MyDeskOutcome) =>
    settleChange({ before: map, deskId, viewerId: marta.id, outcome })

  it('confirms a new desk with the server map and offers to undo', () => {
    const office = officeOf(seatInPlan(exampleOfficePlan, marta.id, exampleDeskId(3, 5)))
    expect(settle(exampleDeskId(3, 5), { status: 'saved', office })).toEqual({
      map: office,
      notice: {
        tone: 'success',
        message: 'Pronto! Agora a sua mesa é a 5, no 3º andar.',
        undo: { deskId: exampleDeskId(4, 25) },
      },
      reload: false,
    })
  })

  it('confirms leaving and offers to take the desk back', () => {
    const office = officeOf(seatInPlan(exampleOfficePlan, marta.id, null))
    expect(settle(null, { status: 'saved', office }).notice).toEqual({
      tone: 'success',
      message: 'Você saiu da mesa 25.',
      undo: { deskId: exampleDeskId(4, 25) },
    })
  })

  it('explains a desk taken a moment before and shows the fresh map', () => {
    const office = officeOf(seatInPlan(exampleOfficePlan, id('diego'), exampleDeskId(4, 7)))
    const settled = settle(exampleDeskId(4, 7), { status: 'desk_taken', office })
    expect(settled.map).toBe(office)
    expect(settled.reload).toBe(false)
    expect(settled.notice).toEqual({
      tone: 'error',
      message: 'Alguém sentou na mesa 7 agora há pouco. Atualizamos a planta: escolha outra mesa livre.',
    })
  })

  it('explains a reserved or removed desk', () => {
    expect(settle(exampleDeskId(4, 30), { status: 'desk_reserved', office: map }).notice.message).toBe(
      'A mesa 30 não está mais livre: o time de Gente a reservou. Atualizamos a planta.',
    )
    expect(settle(exampleDeskId(4, 7), { status: 'unknown_desk', office: map }).notice.message).toBe(
      'A mesa 7 saiu da planta. Atualizamos a planta: escolha outra mesa livre.',
    )
  })

  it('reloads the map when a refusal comes without it', () => {
    const settled = settle(exampleDeskId(4, 7), { status: 'desk_taken', office: null })
    expect(settled.map).toBe(map)
    expect(settled.reload).toBe(true)
  })

  it('rolls back and offers to try again when the request fails', () => {
    expect(settle(exampleDeskId(4, 7), { status: 'failed' })).toEqual({
      map,
      notice: {
        tone: 'error',
        message: 'Não conseguimos trocar a sua mesa. Confira a conexão e tente de novo.',
        retry: { deskId: exampleDeskId(4, 7) },
      },
      reload: false,
    })
    expect(settle(null, { status: 'failed' }).notice.message).toBe(
      'Não conseguimos liberar a sua mesa. Confira a conexão e tente de novo.',
    )
  })

  it('waits for the first day of a person who has not started', () => {
    expect(settle(exampleDeskId(4, 7), { status: 'not_present' }).notice.message).toBe(
      'Você escolhe a sua mesa a partir do seu primeiro dia.',
    )
  })
})

describe('changing a desk', () => {
  it('shows the new desk before the server answers, then the server map', async () => {
    const shown: OfficeMap[] = []
    let release: (outcome: MyDeskOutcome) => void = () => undefined
    const office = officeOf(seatInPlan(exampleOfficePlan, marta.id, exampleDeskId(4, 7)))
    const running = changeDesk({
      before: map,
      viewer: marta,
      deskId: exampleDeskId(4, 7),
      save: () => new Promise((resolve) => (release = resolve)),
      load: async () => map,
      show: (next) => shown.push(next),
    })
    expect(shown).toHaveLength(1)
    expect(findSeat(shown[0] as OfficeMap, marta.id)?.desk.id).toBe(exampleDeskId(4, 7))
    release({ status: 'saved', office })
    const result = await running
    expect(result.map).toBe(office)
    expect(result.notice.tone).toBe('success')
  })

  it('puts the viewer back at the old desk when the save fails or throws', async () => {
    for (const save of [
      async (): Promise<MyDeskOutcome> => ({ status: 'failed' }),
      async () => Promise.reject(new Error('offline')),
    ]) {
      const result = await changeDesk({
        before: map,
        viewer: marta,
        deskId: exampleDeskId(4, 7),
        save,
        load: async () => map,
        show: () => undefined,
      })
      expect(findSeat(result.map, marta.id)?.desk.id).toBe(exampleDeskId(4, 25))
      expect(result.notice.tone).toBe('error')
    }
  })

  it('loads the map again when the refusal does not carry it', async () => {
    const fresh = officeOf(seatInPlan(exampleOfficePlan, id('diego'), exampleDeskId(4, 7)))
    const result = await changeDesk({
      before: map,
      viewer: marta,
      deskId: exampleDeskId(4, 7),
      save: async () => ({ status: 'desk_taken', office: null }),
      load: async () => fresh,
      show: () => undefined,
    })
    expect(result.map).toBe(fresh)
    expect(findSeat(result.map, marta.id)?.desk.id).toBe(exampleDeskId(4, 25))
  })
})

describe('moving between desks with the arrows', () => {
  const fourth = map.floors[1]
  const desks = fourth ? fourth.islands.flatMap((island) => island.desks) : []
  const at = (number: number) =>
    desks.find((item) => item.id === exampleDeskId(4, number)) as (typeof desks)[number]

  it('goes to the neighbor in the same island', () => {
    expect(nearestDesk(desks, at(1), 'right')?.label).toBe('2')
    expect(nearestDesk(desks, at(2), 'left')?.label).toBe('1')
    expect(nearestDesk(desks, at(1), 'down')?.label).toBe('6')
    expect(nearestDesk(desks, at(6), 'up')?.label).toBe('1')
  })

  it('jumps to the next island and stops at the edge', () => {
    expect(nearestDesk(desks, at(5), 'right')?.label).toBe('11')
    expect(nearestDesk(desks, at(1), 'left')).toBeUndefined()
    expect(nearestDesk(desks, at(1), 'up')).toBeUndefined()
  })
})
