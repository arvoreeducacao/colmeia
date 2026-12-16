import { describe, expect, it } from 'vitest'
import { buildOrgChart, type ChartArea } from '../../../../src/org/chart.js'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import {
  allAreaIds,
  areasToReveal,
  branchContents,
  chartMaxZoom,
  chartMinZoom,
  clampChartZoom,
  directMembers,
  firstChartZoom,
  fitChartZoom,
  stepChartZoom,
  topAreaIds,
  wheelChartZoom,
} from './chart-tree.js'

const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })

function flatten(areas: readonly ChartArea[]): ChartArea[] {
  return areas.flatMap((area) => [area, ...flatten(area.areas)])
}

function find(name: string): ChartArea {
  const found = flatten(chart.areas).find((area) => area.name === name)
  if (!found) throw new Error(`missing area ${name}`)
  return found
}

describe('chart zoom', () => {
  it('steps through round levels and snaps a free level to the next one', () => {
    expect(stepChartZoom(1, 1)).toBe(1.1)
    expect(stepChartZoom(1, -1)).toBe(0.9)
    expect(stepChartZoom(0.73, 1)).toBe(0.8)
    expect(stepChartZoom(0.73, -1)).toBe(0.7)
    expect(stepChartZoom(chartMaxZoom, 1)).toBe(chartMaxZoom)
    expect(stepChartZoom(chartMinZoom, -1)).toBe(chartMinZoom)
  })

  it('keeps the zoom between the limits', () => {
    expect(clampChartZoom(3)).toBe(chartMaxZoom)
    expect(clampChartZoom(0.1)).toBe(chartMinZoom)
    expect(wheelChartZoom(1, -100)).toBeGreaterThan(1)
    expect(wheelChartZoom(1, 100)).toBeLessThan(1)
  })

  it('fits a wide chart to the width and never zooms past the real size', () => {
    expect(fitChartZoom(2000, 1000)).toBe(0.5)
    expect(fitChartZoom(800, 1000)).toBe(1)
    expect(fitChartZoom(10000, 1000)).toBe(chartMinZoom)
    expect(fitChartZoom(0, 1000)).toBe(1)
  })

  it('opens a wide chart fitted, but never smaller than readable', () => {
    expect(firstChartZoom(1250, 1000)).toBe(0.8)
    expect(firstChartZoom(4000, 1000)).toBe(0.75)
    expect(firstChartZoom(900, 1000)).toBe(1)
  })
})

describe('chart branches', () => {
  it('lists the people of an area without its lead, the leads of its sub-areas and the top person', () => {
    const technology = find('Tecnologia')
    const members = directMembers(technology, chart.people, chart.top)
    const leads = [technology.lead?.id, ...technology.areas.map((child) => child.lead?.id)]
    expect(members.every((person) => person.teamId === technology.id)).toBe(true)
    expect(members.some((person) => leads.includes(person.id))).toBe(false)
  })

  it('puts the people still arriving after the others', () => {
    const data = find('Dados')
    const members = directMembers(data, chart.people, chart.top)
    expect(members.at(-1)?.name).toBe('Elisa Cardim')
    expect(members.findIndex((person) => person.arriving)).toBe(members.length - 1)
  })

  it('says how many areas and people a branch opens', () => {
    expect(branchContents(3, 0)).toBe('3 áreas')
    expect(branchContents(1, 1)).toBe('1 área · 1 pessoa')
    expect(branchContents(0, 4)).toBe('4 pessoas')
    expect(branchContents(0, 0)).toBe('')
  })

  it('starts with the first level open and can open every level', () => {
    expect([...topAreaIds(chart)]).toEqual(chart.areas.map((area) => area.id))
    const all = allAreaIds(chart)
    expect(all.has(find('Dados').id)).toBe(true)
    expect(all.size).toBeGreaterThan(chart.areas.length)
  })

  it('opens the areas on the way to a person found by the search', () => {
    const reveal = areasToReveal(chart, 'elisa')
    expect(reveal).toEqual(new Set([find('Tecnologia').id, find('Dados').id]))
  })

  it('opens the parent of an area found by its name', () => {
    const reveal = areasToReveal(chart, 'logistica')
    expect(reveal.has(find('Operações').id)).toBe(true)
    expect(reveal.has(find('Tecnologia').id)).toBe(false)
  })

  it('opens nothing without a query', () => {
    expect(areasToReveal(chart, '  ').size).toBe(0)
  })
})
