import { ArrowsOutLineHorizontal, Minus, Plus } from '@phosphor-icons/react'
import {
  type CSSProperties,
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
const panThreshold = 4

type Point = { x: number; y: number }
type Pinch = { distance: number; zoom: number }
type Pan = { id: number; x: number; y: number; left: number; top: number; moved: boolean }

export function clampZoom(zoom: number): number {
  return Math.round(Math.min(maxZoom, Math.max(minZoom, zoom)) * 100) / 100
}

export function stepZoom(zoom: number, direction: 1 | -1): number {
  return clampZoom(direction > 0 ? zoom * zoomStep : zoom / zoomStep)
}

export function wheelZoom(zoom: number, deltaY: number): number {
  return clampZoom(zoom * Math.exp(-deltaY * wheelSensitivity))
}

export function fitInside(available: number, content: number): number {
  if (content <= 0 || available <= 0 || available >= content) return fitZoom
  return clampZoom(available / content)
}

export function anchoredScroll(scroll: number, anchor: number, ratio: number): number {
  return Math.max(0, (scroll + anchor) * ratio - anchor)
}

export const settleMs = 300

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3
}

export function zoomAt(from: number, to: number, t: number): number {
  return Math.round((from + (to - from) * easeOut(Math.min(1, Math.max(0, t)))) * 100) / 100
}

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

export function zoomPercent(zoom: number): string {
  return interpolate(text.level, { percent: String(Math.round(zoom * 100)) })
}

const fillStyle = { '--plan-flex': '1 1 auto' } as CSSProperties

function panStyle(pannable: boolean, panning: boolean): CSSProperties | undefined {
  if (!pannable) return undefined
  return { cursor: panning ? 'grabbing' : 'grab', userSelect: 'none' }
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
  fill = false,
  pannable = false,
  children,
}: {
  label: string
  overlay?: ReactNode
  fill?: boolean
  pannable?: boolean
  children: ReactNode
}) {
  const [zoom, setZoom] = useState(fitZoom)
  const [fit, setFit] = useState(fitZoom)
  const [panning, setPanning] = useState(false)
  const scroller = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const current = useRef(zoom)
  const anchor = useRef<(Point & { ratio: number }) | null>(null)
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<Pinch | null>(null)
  const pan = useRef<Pan | null>(null)
  const swallowClick = useRef(false)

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

  const settle = useRef(0)
  useEffect(() => () => cancelAnimationFrame(settle.current), [])
  const settleTo = useCallback(
    (target: number) => {
      cancelAnimationFrame(settle.current)
      const from = current.current
      if (from === target || reducedMotion()) {
        zoomTo(target)
        return
      }
      const start = performance.now()
      const step = (now: number) => {
        const t = (now - start) / settleMs
        zoomTo(t >= 1 ? target : zoomAt(from, target, t))
        if (t < 1) settle.current = requestAnimationFrame(step)
      }
      settle.current = requestAnimationFrame(step)
    },
    [zoomTo],
  )

  useLayoutEffect(() => {
    const element = scroller.current
    const pending = anchor.current
    anchor.current = null
    if (!element || !pending) return
    element.scrollLeft = anchoredScroll(element.scrollLeft, pending.x, pending.ratio)
    element.scrollTop = anchoredScroll(element.scrollTop, pending.y, pending.ratio)
  })

  useLayoutEffect(() => {
    const element = scroller.current
    const inner = content.current
    if (!fill || !element || !inner) return
    const style = getComputedStyle(element)
    const available =
      element.clientHeight - Number.parseFloat(style.paddingTop) - Number.parseFloat(style.paddingBottom)
    const next = fitInside(available, inner.offsetHeight / current.current)
    setFit(next)
    if (next === current.current) return
    current.current = next
    setZoom(next)
  }, [fill])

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
    swallowClick.current = false
    if (event.pointerType !== 'touch') {
      const element = scroller.current
      if (!pannable || event.button !== 0 || !element) return
      pan.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
        moved: false,
      }
      return
    }
    touches.current.set(event.pointerId, local(event))
    if (touches.current.size === 2)
      pinch.current = { distance: distance([...touches.current.values()]), zoom: current.current }
  }

  const dragTo = (event: PointerEvent<HTMLElement>, drag: Pan) => {
    const element = scroller.current
    if (!element) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < panThreshold) return
      drag.moved = true
      element.setPointerCapture(event.pointerId)
      setPanning(true)
    }
    element.scrollLeft = drag.left - dx
    element.scrollTop = drag.top - dy
  }

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = pan.current
    if (drag && drag.id === event.pointerId) {
      dragTo(event, drag)
      return
    }
    if (!touches.current.has(event.pointerId)) return
    touches.current.set(event.pointerId, local(event))
    const start = pinch.current
    const points = [...touches.current.values()]
    if (!start || points.length !== 2 || start.distance === 0) return
    zoomTo(clampZoom((start.zoom * distance(points)) / start.distance), midpoint(points))
  }

  const onPointerEnd = (event: PointerEvent<HTMLElement>) => {
    const drag = pan.current
    if (drag && drag.id === event.pointerId) {
      pan.current = null
      if (drag.moved) {
        swallowClick.current = true
        setPanning(false)
      }
    }
    touches.current.delete(event.pointerId)
    if (touches.current.size < 2) pinch.current = null
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === '+' || event.key === '=') zoomTo(stepZoom(current.current, 1))
    else if (event.key === '-') zoomTo(stepZoom(current.current, -1))
    else if (event.key === '0') settleTo(fit)
    else return
    event.preventDefault()
  }

  return (
    <div
      className={overlay ? 'plan-viewport has-overlay' : 'plan-viewport'}
      style={fill ? fillStyle : undefined}
    >
      <section
        ref={scroller}
        className="office-plan"
        style={panStyle(pannable, panning)}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable plan must take keyboard focus to scroll and zoom
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(event) => {
          if (!swallowClick.current) return
          swallowClick.current = false
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        <div ref={content} className="plan-zoom" style={{ width: `${zoom * 100}%` }}>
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
          disabled={zoom === fit}
          onClick={() => settleTo(fit)}
        >
          <ArrowsOutLineHorizontal aria-hidden="true" />
        </button>
      </fieldset>
    </div>
  )
}
