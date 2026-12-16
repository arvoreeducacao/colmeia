import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { buildOfficeMap, type MapFloor } from '../../../../src/org/office.js'
import { exampleAssignments, exampleFloors } from '../../../../src/org/office-fixtures.js'
import { FloorPlan, planBounds } from './floor-plan.js'
import {
  anchoredScroll,
  clampZoom,
  fitInside,
  settleMs,
  zoomAt,
  fitZoom,
  maxZoom,
  minZoom,
  PlanViewport,
  stepZoom,
  wheelZoom,
  zoomPercent,
} from './plan-viewport.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})
const floor = map.floors[0] as MapFloor

describe('plan zoom steps', () => {
  it('starts fitted to the panel width', () => {
    expect(fitZoom).toBe(1)
  })

  it('steps in and out and stops at the limits', () => {
    expect(stepZoom(1, 1)).toBe(1.25)
    expect(stepZoom(1.25, -1)).toBe(1)
    expect(stepZoom(maxZoom, 1)).toBe(maxZoom)
    expect(stepZoom(minZoom, -1)).toBe(minZoom)
    expect(clampZoom(10)).toBe(maxZoom)
    expect(clampZoom(0.1)).toBe(minZoom)
  })

  it('zooms in when the wheel goes up and out when it goes down', () => {
    expect(wheelZoom(1, -100)).toBeGreaterThan(1)
    expect(wheelZoom(1, 100)).toBeLessThan(1)
  })

  it('keeps the point under the pointer in place', () => {
    expect(anchoredScroll(0, 100, 2)).toBe(100)
    expect(anchoredScroll(200, 50, 0.5)).toBe(75)
    expect(anchoredScroll(0, 100, 0.5)).toBe(0)
  })

  it('opens with the whole plan in sight, never zoomed past the panel width', () => {
    expect(fitInside(600, 200)).toBe(fitZoom)
    expect(fitInside(500, 400)).toBe(fitZoom)
    expect(fitInside(300, 400)).toBe(0.75)
    expect(fitInside(100, 1000)).toBe(minZoom)
    expect(fitInside(400, 0)).toBe(fitZoom)
    expect(fitInside(0, 400)).toBe(fitZoom)
  })

  it('eases back to the fitted zoom in 300 ms', () => {
    expect(settleMs).toBe(300)
    expect(zoomAt(2, 1, 0)).toBe(2)
    expect(zoomAt(2, 1, 1)).toBe(1)
    expect(zoomAt(2, 1, 0.5)).toBeLessThan(1.5)
    expect(zoomAt(2, 1, 3)).toBe(1)
  })

  it('shows the zoom as a percentage', () => {
    expect(zoomPercent(1.25)).toBe('125%')
  })
})

describe('plan bounds', () => {
  it('is the floor itself when everything fits inside', () => {
    expect(planBounds(floor)).toEqual({ x: 0, y: 0, width: floor.width, height: floor.height })
  })

  it('grows to show an island drawn past the right edge', () => {
    const island = floor.islands[0]
    const desk = island?.desks[0]
    if (!island || !desk) throw new Error('example floor needs an island with a desk')
    const wide: MapFloor = {
      ...floor,
      islands: [{ ...island, desks: [{ ...desk, x: floor.width + 10 }] }],
    }
    const bounds = planBounds(wide)
    expect(bounds.x).toBe(0)
    expect(bounds.x + bounds.width).toBeGreaterThan(floor.width + 10 + desk.width)
    expect(renderToStaticMarkup(<FloorPlan floor={wide} selection={null} />)).toContain(
      `viewBox="0 0 ${bounds.width} ${floor.height}"`,
    )
  })
})

describe('plan viewport', () => {
  const html = renderToStaticMarkup(
    <PlanViewport label="Planta do andar">
      <FloorPlan floor={floor} selection={null} />
    </PlanViewport>,
  )

  it('fits the floor to the panel width by default', () => {
    expect(html).toContain('class="plan-zoom" style="width:100%"')
    expect(html).toContain('100%</output>')
  })

  it('is a focusable region with the plan label', () => {
    expect(html).toMatch(/<section[^>]*class="office-plan"[^>]*aria-label="Planta do andar"[^>]*tabindex="0"/)
  })

  it('offers zoom out, zoom in and fit, with fit off while already fitted', () => {
    expect(html).toContain('aria-label="Afastar"')
    expect(html).toContain('aria-label="Aproximar"')
    expect(html).toMatch(/aria-label="Caber na tela"[^>]*disabled/)
  })

  it('marks a plan that fills the panel and can be dragged', () => {
    const draggable = renderToStaticMarkup(
      <PlanViewport label="Planta do andar" fill pannable>
        <FloorPlan floor={floor} selection={null} />
      </PlanViewport>,
    )
    expect(draggable).toContain('class="plan-viewport" style="--plan-flex:1 1 auto"')
    expect(draggable).toContain('class="office-plan" style="cursor:grab;user-select:none"')
    expect(html).toContain('<div class="plan-viewport"><section')
  })
})
