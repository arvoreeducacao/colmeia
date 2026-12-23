import '@xyflow/react/dist/style.css'
import { ArrowsInLineVertical, ArrowsOutLineVertical, CaretRight } from '@phosphor-icons/react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  type NodeProps,
  type NodeTypes,
  Position,
  ReactFlow,
  type ReactFlowInstance,
  useReactFlow,
  useViewport,
} from '@xyflow/react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { OrgChart } from '../../../../src/org/chart.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { areaNodeId, type ChartLayout, type ChartNode, cardHeight, layoutChart } from './chart-layout.js'
import { messages } from './messages.js'
import { AreaNode, PersonNode } from './org-node.js'
import { areaMatches, personMatches } from './search.js'

const text = messages.orgChart
const minZoom = 0.3
const maxZoom = 1.5
const fitOptions = { padding: '32px', minZoom: 0.6, maxZoom: 1 }
const topMargin = 24

async function fitToTop(flow: Pick<ReactFlowInstance, 'fitView' | 'getViewport' | 'setViewport'>) {
  await flow.fitView(fitOptions)
  const { x, zoom } = flow.getViewport()
  await flow.setViewport({ x, y: topMargin, zoom })
}

type ChartContext = {
  query: string
  picked: string | null
  onToggle: (areaId: string) => void
  onOpen: (areaId: string) => void
}

const ChartState = createContext<ChartContext>({
  query: '',
  picked: null,
  onToggle: () => undefined,
  onOpen: () => undefined,
})

export const clickSlop = 4
const focusDuration = 300
const easeOut = (t: number) => 1 - (1 - t) ** 3

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

function Hidden({
  type,
  position,
  id,
  offset,
}: {
  type: 'source' | 'target'
  position: Position
  id: string
  offset?: { top?: number; left?: number }
}) {
  return (
    <Handle
      type={type}
      position={position}
      id={id}
      className="org-handle"
      isConnectable={false}
      style={offset}
    />
  )
}

export function nodeMatches(node: ChartNode, query: string): boolean {
  if (node.data.kind === 'area') return areaMatches(node.data.area, query)
  return personMatches(node.data.person, query)
}

function TopFlowNode({ data }: NodeProps<ChartNode>) {
  const { query } = useContext(ChartState)
  if (data.kind !== 'top') return null
  return (
    <div className="org-flow-node">
      <PersonNode person={data.person} query={query} />
      <Hidden type="source" position={Position.Bottom} id="down" />
    </div>
  )
}

function AreaFlowNode({ data }: NodeProps<ChartNode>) {
  const { query, picked, onToggle, onOpen } = useContext(ChartState)
  if (data.kind !== 'area') return null
  const { area, contents, open, top } = data
  return (
    <div className="org-flow-node">
      <Hidden type="target" position={Position.Top} id="up" />
      <Hidden type="target" position={Position.Left} id="side" offset={{ top: cardHeight / 2 }} />
      <AreaNode
        area={area}
        query={query}
        top={top}
        picked={picked === area.id}
        onOpen={() => onOpen(area.id)}
      />
      {contents ? (
        <button
          type="button"
          className="org-toggle nodrag nopan"
          aria-expanded={open}
          aria-label={interpolate(text.tree.toggle, { area: area.name, contents })}
          onClick={() => onToggle(area.id)}
        >
          <CaretRight aria-hidden="true" />
          <span>{contents}</span>
        </button>
      ) : null}
      {contents ? (
        <Hidden type="source" position={Position.Bottom} id="branch" offset={{ left: 24 }} />
      ) : null}
    </div>
  )
}

function PersonFlowNode({ data }: NodeProps<ChartNode>) {
  const { query } = useContext(ChartState)
  if (data.kind !== 'person') return null
  return (
    <div className="org-flow-node">
      <Hidden type="target" position={Position.Left} id="side" offset={{ top: cardHeight / 2 }} />
      <PersonNode person={data.person} query={query} arriving={data.person.arriving} />
    </div>
  )
}

const nodeTypes: NodeTypes = { top: TopFlowNode, area: AreaFlowNode, person: PersonFlowNode }

export const chartAriaLabels = {
  'node.a11yDescription.default': '',
  'node.a11yDescription.keyboardDisabled': '',
  'edge.a11yDescription.default': '',
  'controls.ariaLabel': text.zoom.label,
  'controls.zoomIn.ariaLabel': text.zoom.in,
  'controls.zoomOut.ariaLabel': text.zoom.out,
  'controls.fitView.ariaLabel': text.zoom.fit,
  'minimap.ariaLabel': text.zoom.map,
}

function ZoomLevel() {
  const { zoom } = useViewport()
  return (
    <output className="org-zoom-level" aria-live="polite">
      {interpolate(text.zoom.level, { percent: String(Math.round(zoom * 100)) })}
    </output>
  )
}

function ZoomControls() {
  const flow = useReactFlow()
  return (
    <Controls
      className="org-zoom"
      position="bottom-right"
      orientation="horizontal"
      showInteractive={false}
      onFitView={() => void fitToTop(flow)}
    >
      <ZoomLevel />
    </Controls>
  )
}

function FocusMatch({ target }: { target: string | null }) {
  const flow = useReactFlow()
  useEffect(() => {
    if (!target) return
    void flow.fitView({
      nodes: [{ id: target }],
      minZoom: 0.8,
      maxZoom: 1,
      duration: reducedMotion() ? 0 : focusDuration,
      ease: easeOut,
    })
  }, [flow, target])
  return null
}

type Picked = { areaId: string; at: number }

export function branchNodeIds(layout: Pick<ChartLayout, 'edges'>, areaId: string): string[] {
  const id = areaNodeId(areaId)
  return [id, ...layout.edges.filter((edge) => edge.source === id).map((edge) => edge.target)]
}

function FocusArea({ picked, layout }: { picked: Picked | null; layout: ChartLayout }) {
  const flow = useReactFlow()
  const latest = useRef(layout)
  latest.current = layout
  useEffect(() => {
    if (!picked) return
    const nodes = branchNodeIds(latest.current, picked.areaId).map((id) => ({ id }))
    void flow.fitView({
      nodes,
      padding: '32px',
      minZoom: 0.6,
      maxZoom: 1,
      duration: reducedMotion() ? 0 : focusDuration,
      ease: easeOut,
    })
  }, [flow, picked])
  return null
}

export function ChartView({
  chart,
  query,
  expanded,
  onToggle,
}: {
  chart: OrgChart
  query: string
  expanded: ReadonlySet<string>
  onToggle: (areaId: string) => void
}) {
  const layout = useMemo(() => layoutChart(chart, expanded), [chart, expanded])
  const [picked, setPicked] = useState<Picked | null>(null)
  const onOpen = useCallback(
    (areaId: string) => {
      if (!expanded.has(areaId)) onToggle(areaId)
      setPicked({ areaId, at: Date.now() })
    },
    [expanded, onToggle],
  )
  const state = useMemo(
    () => ({ query, picked: picked?.areaId ?? null, onToggle, onOpen }),
    [query, picked, onToggle, onOpen],
  )
  const focus = query.trim() ? (layout.nodes.find((node) => nodeMatches(node, query))?.id ?? null) : null
  return (
    <ChartState.Provider value={state}>
      <section className="org-stage" aria-label={text.tree.label}>
        <ReactFlow
          nodes={layout.nodes}
          edges={layout.edges}
          nodeTypes={nodeTypes}
          onInit={(flow) => void fitToTop(flow)}
          onPaneClick={() => setPicked(null)}
          paneDragThreshold={clickSlop}
          minZoom={minZoom}
          maxZoom={maxZoom}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnScroll
          zoomOnPinch
          zoomOnDoubleClick={false}
          ariaLabelConfig={chartAriaLabels}
          attributionPosition="bottom-left"
        >
          <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--cera-empty)" bgColor="var(--hover)" />
          <ZoomControls />
          <MiniMap
            className="org-map"
            position="bottom-right"
            pannable
            zoomable
            nodeClassName="org-map-node"
            nodeBorderRadius={6}
            style={{ width: 152, height: 104 }}
            maskColor="color-mix(in srgb, var(--canvas) 72%, transparent)"
          />
          <FocusMatch target={focus} />
          <FocusArea picked={picked} layout={layout} />
        </ReactFlow>
      </section>
    </ChartState.Provider>
  )
}

export function BranchTools({ onExpand, onCollapse }: { onExpand: () => void; onCollapse: () => void }) {
  return (
    <div className="org-branch-tools">
      <Button variant="quiet" onClick={onExpand}>
        <ArrowsOutLineVertical aria-hidden="true" />
        {text.tree.expandAll}
      </Button>
      <Button variant="quiet" onClick={onCollapse}>
        <ArrowsInLineVertical aria-hidden="true" />
        {text.tree.collapseAll}
      </Button>
    </div>
  )
}
