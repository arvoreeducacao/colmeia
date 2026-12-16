import { describe, expect, it } from 'vitest'
import { buildOrgChart, type ChartArea } from '../../../../src/org/chart.js'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import {
  areaNodeId,
  arrivingSpace,
  cardHeight,
  columnGap,
  indent,
  layoutChart,
  personNodeId,
  rowGap,
  toggleSpace,
  topGap,
  widths,
} from './chart-layout.js'
import { allAreaIds, topAreaIds } from './chart-tree.js'

const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })

function flatten(areas: readonly ChartArea[]): ChartArea[] {
  return areas.flatMap((area) => [area, ...flatten(area.areas)])
}

function find(name: string): ChartArea {
  const found = flatten(chart.areas).find((area) => area.name === name)
  if (!found) throw new Error(`missing area ${name}`)
  return found
}

describe('chart layout', () => {
  it('puts the top person centered above one column per top area', () => {
    const { nodes, width } = layoutChart(chart, new Set())
    const top = nodes.find((node) => node.type === 'top')
    expect(top?.position.y).toBe(0)
    expect((top?.position.x ?? 0) + widths.top / 2).toBe(width / 2)
    const columns = nodes.filter((node) => node.data.kind === 'area' && node.data.top)
    expect(columns).toHaveLength(chart.areas.length)
    expect(columns.every((node) => node.position.y === cardHeight + topGap)).toBe(true)
    expect(columns[1]?.position.x).toBe(widths.area + columnGap)
  })

  it('shows only the top areas while everything is closed', () => {
    const { nodes, edges } = layoutChart(chart, new Set())
    expect(nodes).toHaveLength(chart.areas.length + 1)
    expect(edges.every((edge) => edge.sourceHandle === 'down' && edge.targetHandle === 'up')).toBe(true)
  })

  it('stacks the sub-areas and the people of an open area under it, one step to the right', () => {
    const technology = find('Tecnologia')
    const { nodes, edges } = layoutChart(chart, topAreaIds(chart))
    const parent = nodes.find((node) => node.id === areaNodeId(technology.id))
    const children = technology.areas.map((child) => nodes.find((node) => node.id === areaNodeId(child.id)))
    expect(parent?.height).toBe(cardHeight + toggleSpace)
    expect(children.every((node) => node?.position.x === (parent?.position.x ?? 0) + indent)).toBe(true)
    expect(children[0]?.position.y).toBe((parent?.position.y ?? 0) + (parent?.height ?? 0) + rowGap)
    expect(edges).toContainEqual(
      expect.objectContaining({
        source: areaNodeId(technology.id),
        target: areaNodeId(technology.areas[0]?.id ?? ''),
        sourceHandle: 'branch',
        targetHandle: 'side',
      }),
    )
  })

  it('leaves room for the badge of a person still arriving', () => {
    const technology = find('Tecnologia')
    const data = find('Dados')
    const { nodes } = layoutChart(chart, new Set([technology.id, data.id]))
    const elisa = nodes.find((node) => node.id === personNodeId(examplePeopleIds.elisa ?? ''))
    const index = nodes.findIndex((node) => node.id === elisa?.id)
    const previous = nodes[index - 1]
    expect(elisa?.position.y).toBe(
      (previous?.position.y ?? 0) + (previous?.height ?? 0) + rowGap + arrivingSpace,
    )
  })

  it('never puts two cards of the same column on top of each other', () => {
    const { nodes } = layoutChart(chart, allAreaIds(chart))
    const boxes = nodes.map((node) => ({
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      right: node.position.x + (node.width ?? 0),
      bottom: node.position.y + (node.height ?? 0),
    }))
    for (const a of boxes)
      for (const b of boxes)
        if (a.id !== b.id)
          expect(a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom, `${a.id} ${b.id}`).toBe(
            false,
          )
  })

  it('draws every person once when everything is open', () => {
    const { nodes, height } = layoutChart(chart, allAreaIds(chart))
    const ids = nodes.map((node) => node.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain(personNodeId(examplePeopleIds.lara ?? ''))
    expect(height).toBeGreaterThan(cardHeight * 4)
  })
})
