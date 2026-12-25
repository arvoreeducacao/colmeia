import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleAssignments, exampleFloors } from '../../../../src/org/office-fixtures.js'
import { clearOf, labelBox, overlaps } from './office-3d.js'
import { OfficeContent } from './office-page.js'
import { readOfficeView, rememberOfficeView } from './office-view.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})

function storage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

afterEach(() => vi.unstubAllGlobals())

const page = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OfficeContent map={map} />
    </MemoryRouter>,
  )

describe('how to see the floor', () => {
  it('starts on the plan and remembers the choice', () => {
    vi.stubGlobal('localStorage', storage())
    expect(readOfficeView()).toBe('plan')
    rememberOfficeView('scene')
    expect(readOfficeView()).toBe('scene')
    rememberOfficeView('plan')
    expect(readOfficeView()).toBe('plan')
  })

  it('falls back to the plan when the browser keeps nothing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(readOfficeView()).toBe('plan')
    expect(() => rememberOfficeView('scene')).not.toThrow()
  })

  it('offers the plan and the 3D view beside the floors', () => {
    vi.stubGlobal('localStorage', storage())
    const html = page()
    expect(html).toContain('aria-label="Como ver o andar"')
    expect(html).toContain('<svg class="plan"')
    expect(html).not.toContain('Arraste para girar')
  })

  it('opens in 3D for who chose it, with the plan until it loads and the lists at hand', () => {
    vi.stubGlobal('localStorage', storage({ 'colmeia.office.view': 'scene' }))
    const html = page()
    expect(html).toContain('<svg class="plan"')
    expect(html).toContain('Montando o andar em 3D…')
    expect(html).toContain('Arraste para girar')
    expect(html).toContain('Salas deste andar')
  })
})

describe('labels over the floor', () => {
  const size = { width: 60, height: 20 }

  it('meets only when both sides cross', () => {
    const label = labelBox({ x: 100, y: 100 }, size)
    expect(label).toEqual({ left: 70, right: 130, top: 80, bottom: 100 })
    expect(overlaps(label, labelBox({ x: 150, y: 110 }, size))).toBe(true)
    expect(overlaps(label, labelBox({ x: 160, y: 100 }, size))).toBe(false)
    expect(overlaps(label, labelBox({ x: 100, y: 125 }, size))).toBe(false)
  })

  it('slides the name of a team away from a face and stays put when there is no room', () => {
    const face = labelBox({ x: 100, y: 100 }, { width: 22, height: 22 })
    expect(clearOf({ x: 100, y: 100 }, size, [])).toEqual({ x: 100, y: 100 })
    expect(clearOf({ x: 100, y: 100 }, size, [face])).toEqual({ x: 58, y: 100 })
    expect(clearOf({ x: 100, y: 100 }, size, [face], 180)).toEqual({ x: 58, y: 100 })
    expect(
      clearOf({ x: 40, y: 100 }, size, [labelBox({ x: 40, y: 100 }, { width: 22, height: 22 })], 400),
    ).toEqual({ x: 82, y: 100 })
    expect(clearOf({ x: 100, y: 100 }, size, [face], 400, 20)).toEqual({ x: 100, y: 100 })
    const crowd = labelBox({ x: 100, y: 100 }, { width: 400, height: 22 })
    expect(clearOf({ x: 100, y: 100 }, size, [crowd])).toEqual({ x: 100, y: 100 })
  })

  it('takes no room before it is measured', () => {
    expect(labelBox({ x: 5, y: 5 }, undefined)).toEqual({ left: 5, right: 5, top: 5, bottom: 5 })
  })
})
