import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildOfficeMap, type OfficeMap } from '../../../../src/org/office.js'
import {
  exampleAssignments,
  exampleDeskId,
  exampleFloors,
  exampleRoomId,
} from '../../../../src/org/office-fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import { FloorPlan, planSummary, roomDetails } from './floor-plan.js'
import { OfficeContent, ResultItem } from './office-page.js'
import { findSeat, floorStats, searchOffice } from './office-search.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})
const third = map.floors[0]
const fourth = map.floors[1]
if (!third || !fourth) throw new Error('example office needs two floors')

const id = (key: string) => examplePeopleIds[key] as string

describe('office search', () => {
  it('finds people by name or team and rooms by name, people first', () => {
    const results = searchOffice(map, 'gente')
    expect(
      results.map((result) => (result.kind === 'person' ? result.person.name : result.room.name)),
    ).toEqual(['Caetano Ribas', 'Joana Prates', 'Marta Quintela'])
    const rooms = searchOffice(map, 'NECTAR')
    expect(rooms).toHaveLength(1)
    expect(rooms[0]?.kind).toBe('room')
    expect(rooms[0]?.floor.name).toBe('4º andar')
  })

  it('describes a found room with its floor', () => {
    const result = searchOffice(map, 'cera')[0]
    expect(result?.kind === 'room' ? result.room.capacity : null).toBe(4)
    expect(result?.floor.name).toBe('3º andar')
  })

  it('finds nothing without a query', () => {
    expect(searchOffice(map, '  ')).toEqual([])
  })

  it('finds the desk of a person and counts the desks of a floor', () => {
    expect(findSeat(map, id('hugo'))?.desk.label).toBe('11')
    expect(findSeat(map, id('fabio'))).toBeUndefined()
    expect(floorStats(fourth)).toEqual({ desks: 48, taken: 17 })
  })
})

describe('floor plan', () => {
  const plan = (selection: Parameters<typeof FloorPlan>[0]['selection'] = null) =>
    renderToStaticMarkup(<FloorPlan floor={fourth} selection={selection} />)

  it('fills the restrooms with a hatch the browser can resolve', () => {
    const match = /fill:url\(#([^)]+)\)/.exec(plan())
    expect(match?.[1]).toMatch(/^[\w-]+$/)
    expect(plan()).toContain(`<pattern id="${match?.[1]}"`)
  })

  it('names the floor and sums it up for screen readers', () => {
    expect(plan()).toContain('role="img"')
    expect(plan()).toContain('>Planta do 4º andar</title>')
    expect(planSummary(fourth)).toBe('4 salas e 17 de 48 mesas ocupadas')
  })

  it('draws rooms with seats and equipment, zones and desks with initials or numbers', () => {
    const html = plan()
    expect(html).toContain('>Jardim</text>')
    expect(html).toContain('>7 lugares · TV</text>')
    expect(html).toContain('>recepção</text>')
    expect(html).toContain('>Copa</text>')
    expect(html).toContain('<title>Mesa 25 · Marta Quintela</title>')
    expect(html).toContain('>MQ</text>')
    expect(html).toContain('<title>Mesa 5 · livre</title>')
  })

  it('marks the picked desk with the first name and the picked room', () => {
    const picked = plan({ kind: 'desk', id: exampleDeskId(4, 25) })
    expect(picked).toContain('class="plan-desk is-taken is-selected"')
    expect(picked).toContain('<text x="283" y="566" text-anchor="middle">Marta · mesa 25</text>')
    expect(plan({ kind: 'room', id: exampleRoomId(4, 1) })).toContain('class="plan-room is-selected"')
  })

  it('writes room details with the plural of seats', () => {
    expect(
      roomDetails({
        id: 'room-x',
        name: 'Sala',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        capacity: 1,
        equipment: [],
      }),
    ).toBe('1 lugar')
  })
})

describe('office page', () => {
  const page = (data: OfficeMap = map, viewerId?: string, present = true) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <OfficeContent
          map={data}
          viewer={
            viewerId ? { person: { id: viewerId, name: 'Pessoa', teamName: null }, present } : undefined
          }
        />
      </MemoryRouter>,
    )

  it('opens on the floor where the viewer sits', () => {
    expect(page(map, id('marta'))).toMatch(/aria-checked="true"[^>]*>4º andar<\/button>/)
    expect(page(map, id('jorge'))).toMatch(/aria-checked="true"[^>]*>3º andar<\/button>/)
    expect(page(map)).toMatch(/aria-checked="true"[^>]*>3º andar<\/button>/)
  })

  it('lists the rooms of the floor and the desks taken', () => {
    const html = page(map, id('marta'))
    expect(html).toContain('Salas deste andar<span class="e-num">4</span>')
    expect(html).toContain('<b>Favo</b><small>7 lugares</small>')
    expect(html).toContain('Mesas ocupadas<span class="e-num">17 de 48 mesas</span>')
    expect(html).toContain('placeholder="Achar alguém ou uma sala"')
  })

  it('leaves the desks out on a floor that only has rooms', () => {
    const roomsOnly = { ...fourth, islands: [] }
    const html = page({ ...map, floors: [roomsOnly] })
    expect(html).toContain('Salas deste andar<span class="e-num">4</span>')
    expect(html).not.toContain('Mesas ocupadas')
    expect(html).not.toContain('Mesas livres')
    expect(html).not.toContain('mesa livre')
    expect(planSummary(roomsOnly)).toBe('4 salas')
  })

  it('shows the legend of the plan', () => {
    const html = page()
    expect(html).toContain('mesa livre')
    expect(html).toContain('mesa ocupada')
    expect(html).toContain('mesa reservada')
    expect(html).toContain('selecionada')
    expect(html).not.toContain('sua mesa</li>')
    expect(page(map, id('jorge'))).toContain('sua mesa</li>')
  })

  it('shows my desk in the side panel with a way to leave it', () => {
    const html = page(map, id('marta'))
    expect(html).toContain('Sua mesa</h2>')
    expect(html).toContain('Mesa 25 · 4º andar')
    expect(html).toContain('Mostrar na planta')
    expect(html).toContain('Sair da minha mesa')
  })

  it('tells a person without a desk how to pick one, and waits for the first day of a new hire', () => {
    const none = page(map, id('murilo'))
    expect(none).toContain('Você ainda não tem mesa')
    expect(none).toContain('Escolha uma mesa livre na planta e toque em Sentar aqui.')
    const early = page(map, id('murilo'), false)
    expect(early).toContain('Você escolhe a sua mesa a partir do seu primeiro dia.')
    expect(early).not.toContain('Sair da minha mesa')
  })

  it('turns every desk into a button named with its state, one tab stop per floor', () => {
    const html = page(map, id('marta'))
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Mesa 25, sua mesa"')
    expect(html).toContain('aria-label="Mesa 5, livre"')
    expect(html).toContain('aria-label="Mesa 26, ocupada por Joana Prates"')
    expect(html).toContain('aria-label="Mesa 30, reservada: Visitantes. Não fica livre para escolher"')
    expect(html).toContain('aria-label="Mesa 18, guardada para quem está chegando"')
    expect(html.match(/class="plan-pick-desk"[^>]*tabindex="0"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-label="Mesa 25, sua mesa" aria-pressed="false" tabindex="0"/)
    expect(html).toContain('class="plan-desk is-taken is-mine"')
    expect(html).toContain('passe de uma mesa para outra com as setas')
  })

  it('says so when there is no floor yet', () => {
    expect(page({ floors: [], seated: 0, headcount: 0 })).toContain('Nenhum andar cadastrado ainda')
  })

  it('links a person found in the search to their page, and a room to nothing', () => {
    const item = (query: string) => {
      const [result] = searchOffice(map, query)
      if (!result) throw new Error(`nothing found for ${query}`)
      return renderToStaticMarkup(
        <MemoryRouter>
          <ResultItem result={result} pressed={false} onPick={() => undefined} />
        </MemoryRouter>,
      )
    }
    const person = item('seixas')
    expect(person).toContain(
      `<a class="office-go" aria-label="Abrir a página de Lara Seixas" title="Abrir a página de Lara Seixas" href="/people/${id('lara')}"`,
    )
    expect(item('favo')).not.toContain('office-go')
  })

  it('has a place of its own in the Eu menu, without the editor of the plan', () => {
    expect(feature.nav).toContainEqual({ slot: 'my_office', to: '/me/office' })
    expect(renderSignedIn('/me/office', fixtureSession, [feature])).toContain(
      'aria-current="page" href="/me/office"',
    )
  })

  it('is in the menu at Escritório e salas', () => {
    expect(feature.nav).toContainEqual({ slot: 'office', to: '/office' })
    expect(renderSignedIn('/office', fixtureSession, [feature])).toContain(
      'aria-current="page" href="/office"',
    )
  })
})
