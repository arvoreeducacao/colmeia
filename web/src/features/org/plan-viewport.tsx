import { ArrowsOutLineHorizontal, Minus, Plus } from '@phosphor-icons/react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { interpolate } from '../../i18n/format.js'
import { messages } from './messages.js'

const text = messages.office.zoom

export const fitZoom = 1
export const minZoom = 0.5
export const maxZoom = 4
export const zoomStep = 1.25
const wheelSensitivity = 0.002

type Point = { x: number; y: number }
type Pinch = { distance: number; zoom: number }

export function clampZoom(zoom: number): number {
  return Math.round(Math.min(maxZoom, Math.max(minZoom, zoom)) * 100) / 100
}

export function stepZoom(zoom: number, direction: 1 | -1): number {
  return clampZoom(direction > 0 ? zoom * zoomStep : zoom / zoomStep)
}

export function wheelZoom(zoom: number, deltaY: number): number {
  return clampZoom(zoom * Math.exp(-deltaY * wheelSensitivity))
}

export function anchoredScroll(scroll: number, anchor: number, ratio: number): number {
  return Math.max(0, (scroll + anchor) * ratio - anchor)
}

export function zoomPercent(zoom: number): string {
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

export function PlanViewport({
  label,
  overlay,
  children,
}: {
  label: string
  overlay?: ReactNode
  children: ReactNode
}) {
  const [zoom, setZoom] = useState(fitZoom)
  const scroller = useRef<HTMLElement>(null)
  const current = useRef(zoom)
  const anchor = useRef<(Point & { ratio: number }) | null>(null)
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<Pinch | null>(null)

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
      zoomTo(wheelZoom(current.current, event.deltaY), {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [zoomTo])

  const local = (event: PointerEvent<HTMLElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'touch') return
    touches.current.set(event.pointerId, local(event))
    if (touches.current.size === 2)
      pinch.current = { distance: distance([...touches.current.values()]), zoom: current.current }
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!touches.current.has(event.pointerId)) return
    touches.current.set(event.pointerId, local(event))
    const start = pinch.current
    const points = [...touches.current.values()]
    if (!start || points.length !== 2 || start.distance === 0) return
    zoomTo(clampZoom((start.zoom * distance(points)) / start.distance), midpoint(points))
  }

  const onPointerEnd = (event: PointerEvent<HTMLElement>) => {
    touches.current.delete(event.pointerId)
    if (touches.current.size < 2) pinch.current = null
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === '+' || event.key === '=') zoomTo(stepZoom(current.current, 1))
    else if (event.key === '-') zoomTo(stepZoom(current.current, -1))
    else if (event.key === '0') zoomTo(fitZoom)
    else return
    event.preventDefault()
  }

  return (
    <div className={overlay ? 'plan-viewport has-overlay' : 'plan-viewport'}>
      <section
        ref={scroller}
        className="office-plan"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable plan must take keyboard focus to scroll and zoom
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div className="plan-zoom" style={{ width: `${zoom * 100}%` }}>
          {children}
        </div>
      </section>
      {overlay}
      <fieldset className="plan-zoom-tools">
        <legend className="e-visually-hidden">{text.label}</legend>
        <button
          type="button"
          aria-label={text.out}
          title={text.out}
          disabled={zoom <= minZoom}
          onClick={() => zoomTo(stepZoom(zoom, -1))}
        >
          <Minus aria-hidden="true" />
        </button>
        <output className="plan-zoom-level" aria-live="polite">
          {zoomPercent(zoom)}
        </output>
        <button
          type="button"
          aria-label={text.in}
          title={text.in}
          disabled={zoom >= maxZoom}
          onClick={() => zoomTo(stepZoom(zoom, 1))}
        >
          <Plus aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={text.fit}
          title={text.fit}
          disabled={zoom === fitZoom}
          onClick={() => zoomTo(fitZoom)}
        >
          <ArrowsOutLineHorizontal aria-hidden="true" />
        </button>
      </fieldset>
    </div>
  )
}
