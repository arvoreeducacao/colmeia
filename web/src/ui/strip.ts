import { type RefObject, useEffect, useRef } from 'react'

const activeItem = '.on, [aria-current="page"], [data-state="active"], [data-state="on"]'

type Scrolled = Pick<HTMLElement, 'scrollLeft' | 'clientWidth' | 'scrollWidth'>

export type HiddenSide = 'start' | 'end' | 'both'

export function hiddenSide({ scrollLeft, clientWidth, scrollWidth }: Scrolled): HiddenSide | null {
  const start = scrollLeft > 1
  const end = scrollLeft + clientWidth < scrollWidth - 1
  if (start && end) return 'both'
  if (start) return 'start'
  return end ? 'end' : null
}

export function centredScroll(
  strip: Pick<HTMLElement, 'clientWidth'>,
  item: { start: number; width: number },
): number {
  return Math.max(0, item.start - (strip.clientWidth - item.width) / 2)
}

function showActive(strip: HTMLElement) {
  if (strip.scrollWidth <= strip.clientWidth) return
  const item = strip.querySelector<HTMLElement>(activeItem)
  if (!item) return
  const start = item.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft
  strip.scrollLeft = centredScroll(strip, { start, width: item.offsetWidth })
}

export function useStrip<T extends HTMLElement>(active: unknown): RefObject<T | null> {
  const ref = useRef<T>(null)
  useEffect(() => {
    const strip = ref.current
    if (!strip) return
    const mark = () => {
      const side = hiddenSide(strip)
      if (side) strip.dataset.more = side
      else delete strip.dataset.more
    }
    mark()
    strip.addEventListener('scroll', mark, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark)
    observer?.observe(strip)
    return () => {
      strip.removeEventListener('scroll', mark)
      observer?.disconnect()
    }
  }, [])
  useEffect(() => {
    if (ref.current && active !== undefined) showActive(ref.current)
  }, [active])
  return ref
}
