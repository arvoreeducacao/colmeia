import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'

export type Box = { top: number; left: number; bottom: number; width: number }

export type Viewport = { width: number; height: number }

export type PopupSize = { width?: number; minWidth?: number; preferredHeight: number }

export type Placement = {
  side: 'below' | 'above'
  top?: number
  bottom?: number
  left: number
  width: number
  maxHeight: number
}

const gap = 4
const margin = 8

export function placePopup(anchor: Box, viewport: Viewport, size: PopupSize): Placement {
  const room = viewport.width - margin * 2
  const width = Math.min(size.width ?? Math.max(anchor.width, size.minWidth ?? 0), room)
  const left = Math.min(Math.max(anchor.left, margin), viewport.width - margin - width)
  const below = viewport.height - anchor.bottom - gap - margin
  const above = anchor.top - gap - margin
  const fits = below >= Math.min(size.preferredHeight, 200)
  const side = fits || below >= above ? 'below' : 'above'
  const maxHeight = Math.max(Math.min(size.preferredHeight, side === 'below' ? below : above), 120)
  return side === 'below'
    ? { side, top: anchor.bottom + gap, left, width, maxHeight }
    : { side, bottom: viewport.height - anchor.top + gap, left, width, maxHeight }
}

export function placementStyle(placement: Placement | null): CSSProperties {
  if (!placement) return { position: 'fixed', visibility: 'hidden', top: 0, left: 0 }
  const { top, bottom, left, width, maxHeight } = placement
  return { position: 'fixed', top, bottom, left, width, maxHeight }
}

export function useAnchoredPopup(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  size: PopupSize,
): Placement | null {
  const [placement, setPlacement] = useState<Placement | null>(null)
  const { width, minWidth, preferredHeight } = size
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null)
      return
    }
    let frame = 0
    const update = () => {
      const element = anchor.current
      if (!element) return
      const rect = element.getBoundingClientRect()
      setPlacement(
        placePopup(
          { top: rect.top, left: rect.left, bottom: rect.bottom, width: rect.width },
          { width: window.innerWidth, height: window.innerHeight },
          { width, minWidth, preferredHeight },
        ),
      )
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
    }
  }, [open, anchor, width, minWidth, preferredHeight])
  return placement
}

export function useOutsidePointer(
  open: boolean,
  inside: readonly RefObject<HTMLElement | null>[],
  onOutside: () => void,
) {
  const latest = useRef({ inside, onOutside })
  latest.current = { inside, onOutside }
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (latest.current.inside.some((ref) => ref.current?.contains(target))) return
      latest.current.onOutside()
    }
    document.addEventListener('pointerdown', onPointer, true)
    return () => document.removeEventListener('pointerdown', onPointer, true)
  }, [open])
}
