import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { layoutPlan, type OfficePlan } from '../../../../src/org/plan.js'
import { buildPeopleList } from '../../../../src/profile/profile.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import { FloorPlan } from './floor-plan.js'
import { OfficeContent } from './office-page.js'
import type { EditorSelection } from './plan-canvas.js'
import { findDesk, type PersonCard } from './plan-edit.js'
import { PlanEditor } from './plan-editor-page.js'
import { type InspectorActions, PlanInspector } from './plan-inspector.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string
const people = buildPeopleList({ ...exampleOrg, today })
const cards = new Map<string, PersonCard>(
  people.rows.map((row) => [row.id, { id: row.id, name: row.name, teamName: row.teamName }]),
)
const nothing = () => undefined
const actions: InspectorActions = {
  select: nothing,
  renameFloor: nothing,
  resizeFloor: nothing,
  moveFloor: nothing,
  removeFloor: nothing,
  addIsland: nothing,
  addRoom: nothing,
  addZone: nothing,
  renameIsland: nothing,
  reshapeIsland: nothing,
  moveItem: nothing,
  removeIsland: nothing,
  updateDesk: nothing,
  seat: nothing,
  updateRoom: nothing,
  removeRoom: nothing,
  updateZone: nothing,
  removeZone: nothing,
}

function editor(plan: OfficePlan = exampleOfficePlan): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <PlanEditor initial={plan} people={people} reload={nothing} />
    </MemoryRouter>,
  )
}

function inspector(selection: EditorSelection, plan: OfficePlan = exampleOfficePlan): string {
  const floor = plan.floors[1]
  if (!floor) throw new Error('example plan needs the fourth floor')
  return renderToStaticMarkup(
    <PlanInspector
      plan={plan}
      floor={floor}
      selection={selection}
      people={cards}
      rows={people.rows}
      actions={actions}
      onMoved={nothing}
    />,
  )
}

describe('plan editor', () => {
  it('opens on the first floor with every island, room and zone as a button on the plan', () => {
    const html = editor()
    expect(html).toContain('<h1>Editar planta</h1>')
    expect(html).toMatch(/aria-checked="true"[^>]*>3º andar<\/button>/)
    expect(html).toContain('aria-label="Vendas"')
    expect(html).toContain('aria-label="Apiário"')
    expect(html).toContain('aria-label="Mesa 1 · Jorge Antunes"')
    expect(html).toContain(
      'aria-label="Planta do 3º andar em edição. Arraste uma ilha, sala ou área para mudar de lugar."',
    )
  })

  it('starts saved, with nothing to undo or redo', () => {
    const html = editor()
    expect(html).toContain('pln-save is-saved')
    expect(html).toContain('Salvo')
    expect(html).toMatch(
      /<button type="button" class="e-btn e-btn-default" disabled=""[^>]*>.*?Desfazer<\/span><\/button>/,
    )
    expect(html).toMatch(
      /<button type="button" class="e-btn e-btn-default" disabled=""[^>]*>.*?Refazer<\/span><\/button>/,
    )
    expect(html).toContain('Ver como mapa')
    expect(html).not.toContain('Salvar planta')
  })

  it('offers details and people side by side', () => {
    const html = editor()
    expect(html).toContain('>Detalhes</button>')
    expect(html).toContain('>Pessoas</button>')
  })

  it('asks for the first floor when the plan is empty', () => {
    const html = editor({ revision: 0, floors: [] })
    expect(html).toContain('Nenhum andar ainda')
    expect(html).toContain('Novo andar')
  })

  it('shows the floor panel with what to add and what is on the floor', () => {
    const html = inspector({ kind: 'floor' })
    expect(html).toContain('Bancada')
    expect(html).toContain('Ilha')
    expect(html).toContain('Adicionar área')
    expect(html).toContain('19 de 48 ocupadas')
    expect(html).toContain('<b class="pln-item-name">Elevadores</b>')
    expect(html).toContain('value="4º andar"')
  })

  it('shows the team, the shape and the desks of an island', () => {
    const islandId = findDesk(exampleOfficePlan, exampleDeskId(4, 25))?.island.id ?? ''
    const html = inspector({ kind: 'island', id: islandId })
    expect(html).toContain('value="Gente e DP"')
    expect(html).toContain('Mesa de cabeceira')
    expect(html).toContain(
      '<b class="pln-item-name">Mesa 25</b><small class="pln-item-meta">Marta Quintela</small>',
    )
    expect(html).toContain('<b class="pln-item-name">Mesa 27</b><small class="pln-item-meta">livre</small>')
  })

  it('shows who sits at a desk with the button to free it', () => {
    const html = inspector({ kind: 'desk', id: exampleDeskId(4, 25) })
    expect(html).toContain('<b>Marta Quintela</b>')
    expect(html).toContain('Liberar mesa')
    expect(html).toContain('placeholder="Buscar pessoa"')
    expect(html).toContain('Reservada para')
  })

  it('says a free desk is free', () => {
    expect(inspector({ kind: 'desk', id: exampleDeskId(4, 27) })).toContain('Mesa livre')
  })

  it('is a route only the people team reaches from the office page', () => {
    expect(feature.routes.map((route) => route.path)).toContain('office/plan')
    const employee = { ...fixtureSession, roles: ['employee' as const] }
    expect(renderSignedIn('/office/plan', employee, [feature])).toContain('Só o time de Gente edita a planta')
  })
})

describe('office map with the plan editor', () => {
  const map = buildOfficeMap({ ...layoutPlan(exampleOfficePlan), ...exampleOrg, today })

  it('shows the edit link to the people team only', () => {
    const page = (canEdit: boolean) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <OfficeContent map={map} viewerId={id('marta')} canEdit={canEdit} />
        </MemoryRouter>,
      )
    expect(page(true)).toContain('href="/office/plan"')
    expect(page(false)).not.toContain('href="/office/plan"')
  })

  it('invites the people team to draw the plan when there is none', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OfficeContent map={{ floors: [], seated: 0, headcount: 0 }} canEdit />
      </MemoryRouter>,
    )
    expect(html).toContain('Desenhe os andares, as ilhas e as mesas')
    expect(html).toContain('href="/office/plan"')
  })

  it('draws a reserved desk, the entrance and chairs on the sides of an island', () => {
    const [, fourth] = exampleOfficePlan.floors
    if (!fourth) throw new Error('example plan needs the fourth floor')
    const plan: OfficePlan = {
      revision: 0,
      floors: [
        {
          ...fourth,
          zones: [
            {
              id: '00000000-0000-4000-8000-333300000001',
              kind: 'entrance',
              label: null,
              x: 20,
              y: 200,
              width: 30,
              height: 110,
            },
          ],
          islands: [
            {
              id: '00000000-0000-4000-8000-333300000002',
              label: 'Atendimento',
              x: 400,
              y: 400,
              rows: 2,
              columns: 2,
              headDesk: true,
              desks: [
                {
                  id: '00000000-0000-4000-8000-333300000003',
                  row: -1,
                  column: 0,
                  label: '1',
                  note: 'Liderança',
                  personId: null,
                },
                {
                  id: '00000000-0000-4000-8000-333300000004',
                  row: 0,
                  column: 0,
                  label: '2',
                  note: null,
                  personId: null,
                },
              ],
            },
          ],
        },
      ],
    }
    const floor = buildOfficeMap({ ...layoutPlan(plan), ...exampleOrg, today }).floors[0]
    if (!floor) throw new Error('plan needs a floor')
    const html = renderToStaticMarkup(<FloorPlan floor={floor} selection={null} />)
    expect(html).toContain('<title>Mesa 1 · reservada: Liderança</title>')
    expect(html).toContain('class="plan-desk is-reserved"')
    expect(html).toContain('>Entrada</text>')
    expect(html).toContain('<rect class="plan-desk-box" x="400" y="400" width="96"')
  })
})
