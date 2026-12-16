import type { Edge, Node } from '@xyflow/react'
import type { ChartArea, ChartPerson, OrgChart } from '../../../../src/org/chart.js'
import { branchContents, directMembers } from './chart-tree.js'

export const cardHeight = 60
export const toggleSpace = 30
export const arrivingSpace = 12
export const indent = 34
export const rowGap = 10
export const columnGap = 28
export const topGap = 52
export const widths = { top: 232, area: 220, branch: 212 } as const

export type TopNodeData = { kind: 'top'; person: ChartPerson }
export type AreaNodeData = {
  kind: 'area'
  area: ChartArea
  top: boolean
  contents: string
  open: boolean
}
export type PersonNodeData = { kind: 'person'; person: ChartPerson }
export type ChartNodeData = TopNodeData | AreaNodeData | PersonNodeData

export type ChartNode = Node<ChartNodeData, 'top' | 'area' | 'person'>

export type ChartLayout = { nodes: ChartNode[]; edges: Edge[]; width: number; height: number }

export const areaNodeId = (id: string) => `area:${id}`
export const personNodeId = (id: string) => `person:${id}`

const edgeStyle = { type: 'smoothstep', pathOptions: { borderRadius: 6, offset: 12 } } as const

function link(source: string, target: string, sourceHandle: string, targetHandle: string): Edge {
  return { id: `${source}->${target}`, source, target, sourceHandle, targetHandle, ...edgeStyle }
}

export function layoutChart(chart: OrgChart, expanded: ReadonlySet<string>): ChartLayout {
  const nodes: ChartNode[] = []
  const edges: Edge[] = []
  const columnsTop = chart.top ? cardHeight + topGap : 0
  let right = 0
  let bottom = 0

  const placeArea = (area: ChartArea, x: number, y: number, depth: number, parent: string | null) => {
    const members = directMembers(area, chart.people, chart.top)
    const contents = branchContents(area.areas.length, members.length)
    const open = contents !== '' && expanded.has(area.id)
    const id = areaNodeId(area.id)
    const width = depth === 0 ? widths.area : widths.branch
    const height = cardHeight + (contents ? toggleSpace : 0)
    nodes.push({
      id,
      type: 'area',
      position: { x, y },
      width,
      height,
      data: { kind: 'area', area, top: depth === 0, contents, open },
    })
    if (parent) edges.push(link(parent, id, 'branch', 'side'))
    else if (chart.top) edges.push(link(personNodeId(chart.top.id), id, 'down', 'up'))
    right = Math.max(right, x + width)
    let next = y + height + rowGap
    if (!open) return next
    for (const child of area.areas) next = placeArea(child, x + indent, next, depth + 1, id)
    for (const person of members) {
      const personId = personNodeId(person.id)
      const offset = person.arriving ? arrivingSpace : 0
      nodes.push({
        id: personId,
        type: 'person',
        position: { x: x + indent, y: next + offset },
        width: widths.branch,
        height: cardHeight,
        data: { kind: 'person', person },
      })
      edges.push(link(id, personId, 'branch', 'side'))
      right = Math.max(right, x + indent + widths.branch)
      next += offset + cardHeight + rowGap
    }
    return next
  }

  let x = 0
  for (const area of chart.areas) {
    right = x + widths.area
    const end = placeArea(area, x, columnsTop, 0, null)
    bottom = Math.max(bottom, end - rowGap)
    x = right + columnGap
  }

  const columnsWidth = Math.max(0, x - columnGap)
  if (chart.top) {
    const center = columnsWidth > 0 ? columnsWidth / 2 : widths.top / 2
    nodes.unshift({
      id: personNodeId(chart.top.id),
      type: 'top',
      position: { x: center - widths.top / 2, y: 0 },
      width: widths.top,
      height: cardHeight,
      data: { kind: 'top', person: chart.top },
    })
    bottom = Math.max(bottom, cardHeight)
  }

  return { nodes, edges, width: Math.max(columnsWidth, chart.top ? widths.top : 0), height: bottom }
}
