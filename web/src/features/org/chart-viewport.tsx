import { ArrowsInSimple, Minus, Plus } from '@phosphor-icons/react'
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { interpolate } from '../../i18n/format.js'
import {
  chartMaxZoom,
  chartMinZoom,
  clampChartZoom,
  firstChartZoom,
  fitChartZoom,
  stepChartZoom,
  wheelChartZoom,
} from './chart-tree.js'
import { messages } from './messages.js'
import { anchoredScroll } from './plan-viewport.js'

const text = messages.orgChart.zoom
const dragThreshold = 4

type Point = { x: number; y: number }
type Drag = { id: number; start: Point; scroll: Point; moving: boolean }

export function chartZoomPercent(zoom: number): string {
  return interpolate(text.level, { percent: String(Math.round(zoom * 100)) })
}

function distance(points: Point[]): number {
  const [a, b] = points
  if (!a || !b) return 0
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function midpoint(points: Point[]): Point {
  const [a, b] = points
  if (!a || !b) return { x: 0, y: 0 }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function startsOnControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, input, select, textarea') !== null
}

export function ChartViewport({
  label,
  tools,
  revealKey = '',
  children,
}: {
  label: string
  tools?: ReactNode
  revealKey?: string
  children: ReactNode
}) {
  const [zoom, setZoom] = useState(1)
  const [panning, setPanning] = useState(false)
  const scroller = useRef<HTMLElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const current = useRef(zoom)
  const anchor = useRef<(Point & { ratio: number }) | null>(null)
  const drag = useRef<Drag | null>(null)
  const dragged = useRef(false)
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)

  const zoomTo = useCallback((next: number, at?: Point) => {
    const previous = current.current
    if (next === previous) return
    const element = scroller.current
    const point =
      at ?? (element ? { x: element.clientWidth / 2, y: element.clientHeight / 2 } : { x: 0, y: 0 })
    anchor.current = { ...point, ratio: next / previous }
    current.current = next
    setZoom(next)
  }, [])

  const measuredFit = useCallback((): { content: number; available: number } | null => {
    const element = scroller.current
    const content = tree.current
    if (!element || !content) return null
    const style = getComputedStyle(element)
    const available =
      element.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    const applied = Number.parseFloat(content.style.zoom) || 1
    return { content: content.getBoundingClientRect().width / applied, available }
  }, [])

  useLayoutEffect(() => {
    const size = measuredFit()
    if (!size) return
    const first = firstChartZoom(size.content, size.available)
    current.current = first
    setZoom(first)
  }, [measuredFit])

  useLayoutEffect(() => {
    const element = scroller.current
    const pending = anchor.current
    anchor.current = null
    if (!element || !pending) return
    element.scrollLeft = anchoredScroll(element.scrollLeft, pending.x, pending.ratio)
    element.scrollTop = anchoredScroll(element.scrollTop, pending.y, pending.ratio)
  })

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const box = element.getBoundingClientRect()
      zoomTo(wheelChartZoom(current.current, event.deltaY), {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [zoomTo])

  useEffect(() => {
    if (!revealKey.trim()) return
    scroller.current?.querySelector('.is-match')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [revealKey])

  const fit = () => {
    const size = measuredFit()
    if (size) zoomTo(fitChartZoom(size.content, size.available), { x: 0, y: 0 })
  }

  const local = (event: PointerEvent<HTMLElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch') {
      touches.current.set(event.pointerId, local(event))
      if (touches.current.size === 2)
        pinch.current = { distance: distance([...touches.current.values()]), zoom: current.current }
      return
    }
    if (event.button !== 0 || startsOnControl(event.target)) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    dragged.current = false
    drag.current = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      scroll: { x: event.currentTarget.scrollLeft, y: event.currentTarget.scrollTop },
      moving: false,
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, local(event))
      const start = pinch.current
      const points = [...touches.current.values()]
      if (!start || points.length !== 2 || start.distance === 0) return
      zoomTo(clampChartZoom((start.zoom * distance(points)) / start.distance), midpoint(points))
      return
    }
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const dx = event.clientX - state.start.x
    const dy = event.clientY - state.start.y
    if (!state.moving) {
      if (Math.hypot(dx, dy) < dragThreshold) return
      state.moving = true
      dragged.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setPanning(true)
    }
    event.currentTarget.scrollLeft = state.scroll.x - dx
    event.currentTarget.scrollTop = state.scroll.y - dy
  }

  const onPointerEnd = (event: PointerEvent<HTMLElement>) => {
    touches.current.delete(event.pointerId)
    if (touches.current.size < 2) pinch.current = null
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    setPanning(false)
  }

  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (!dragged.current) return
    dragged.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === '+' || event.key === '=') zoomTo(stepChartZoom(current.current, 1))
    else if (event.key === '-') zoomTo(stepChartZoom(current.current, -1))
    else if (event.key === '0') zoomTo(1)
    else return
    event.preventDefault()
  }

  return (
    <div className="org-stage">
      <section
        ref={scroller}
        className={panning ? 'org-canvas is-panning' : 'org-canvas'}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the chart scrolls and zooms from the keyboard, so it takes focus
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
        onDragStart={(event) => event.preventDefault()}
      >
        <div ref={tree} className="org-tree" style={{ zoom }}>
          {children}
        </div>
      </section>
      <div className="org-tools">
        {tools}
        <fieldset className="org-zoom">
          <legend className="e-visually-hidden">{text.label}</legend>
          <button
            type="button"
            aria-label={text.out}
            title={text.out}
            disabled={zoom <= chartMinZoom}
            onClick={() => zoomTo(stepChartZoom(zoom, -1))}
          >
            <Minus aria-hidden="true" />
          </button>
          <output className="org-zoom-level" aria-live="polite">
            {chartZoomPercent(zoom)}
          </output>
          <button
            type="button"
            aria-label={text.in}
            title={text.in}
            disabled={zoom >= chartMaxZoom}
            onClick={() => zoomTo(stepChartZoom(zoom, 1))}
          >
            <Plus aria-hidden="true" />
          </button>
          <button type="button" aria-label={text.fit} title={text.fit} onClick={fit}>
            <ArrowsInSimple aria-hidden="true" />
          </button>
        </fieldset>
      </div>
    </div>
  )
}
