import { useEffect } from 'react'
import { sendVisit } from './visits-api.js'

export const settleMs = 1_000
export const beatMs = 30_000
export const maxVisitSeconds = 2 * 60 * 60

export type VisitClock = {
  now: () => number
  visible: () => boolean
  send: (seconds: number) => void
}

export function startVisit({ now, visible, send }: VisitClock) {
  let counted = 0
  let since = visible() ? now() : null
  let opened = false
  const seconds = () => {
    const running = since === null ? 0 : now() - since
    return Math.min(Math.floor((counted + running) / 1000), maxVisitSeconds)
  }
  return {
    open() {
      if (opened) return
      opened = true
      send(0)
    },
    beat() {
      if (opened && since !== null) send(seconds())
    },
    change() {
      if (visible()) {
        since ??= now()
        return
      }
      if (since === null) return
      counted += now() - since
      since = null
      if (opened) send(seconds())
    },
    stop() {
      if (opened && since !== null) send(seconds())
    },
  }
}

export function useVisit(trackId: string, lessonId: string, active: boolean) {
  useEffect(() => {
    if (!active) return
    const visitId = crypto.randomUUID()
    const visit = startVisit({
      now: () => performance.now(),
      visible: () => document.visibilityState === 'visible',
      send: (seconds) => void sendVisit(trackId, lessonId, visitId, seconds),
    })
    const settle = setTimeout(visit.open, settleMs)
    const beat = setInterval(visit.beat, beatMs)
    document.addEventListener('visibilitychange', visit.change)
    return () => {
      clearTimeout(settle)
      clearInterval(beat)
      document.removeEventListener('visibilitychange', visit.change)
      visit.stop()
    }
  }, [trackId, lessonId, active])
}
