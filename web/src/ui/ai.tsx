import { CaretDown, CaretRight, Check } from '@phosphor-icons/react'
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { interpolate, plural } from '../i18n/format.js'
import { messages } from './messages.js'

export type AiMarkState = 'idle' | 'working' | 'done'

const bees = [
  { cx: 4.4, cy: 11.3, r: 0.9, opacity: 0.55, gx: 4.4, gy: -3.5 },
  { cx: 6.4, cy: 9.5, r: 1.1, opacity: 0.75, gx: 2.4, gy: -1.7 },
  { cx: 8.8, cy: 7.8, r: 1.35, opacity: 1, gx: 0, gy: 0 },
  { cx: 11.6, cy: 5.6, r: 1.5, opacity: 1, gx: -2.8, gy: 2.2 },
  { cx: 10.8, cy: 9.9, r: 0.95, opacity: 0.85, gx: -2, gy: -2.1 },
] as const

export function AiMark({
  state = 'idle',
  size = 'md',
  className,
}: {
  state?: AiMarkState
  size?: 'md' | 'lg'
  className?: string
}) {
  const names = [
    'e-ai-mark',
    size === 'lg' ? 'is-lg' : '',
    state === 'idle' ? '' : `is-${state}`,
    className ?? '',
  ]
  return (
    <svg className={names.filter(Boolean).join(' ')} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {bees.map((bee) => (
        <circle
          key={`${bee.cx}-${bee.cy}`}
          cx={bee.cx}
          cy={bee.cy}
          r={bee.r}
          opacity={bee.opacity}
          style={{ '--gx': `${bee.gx}px`, '--gy': `${bee.gy}px` } as CSSProperties}
        />
      ))}
    </svg>
  )
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}

export function elapsedSeconds(startedAt: number, now: number): number {
  return Math.max(1, Math.round((now - startedAt) / 1000))
}

export function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [startedAt])
  return startedAt === null ? 0 : elapsedSeconds(startedAt, now)
}

export function AiWork({
  working,
  label,
  doneLabel,
  startedAt,
  seconds,
  steps,
}: {
  working: boolean
  label: string
  doneLabel: string
  startedAt: number | null
  seconds: number | null
  steps: readonly string[]
}) {
  const [open, setOpen] = useState(true)
  const running = useElapsed(working ? startedAt : null)
  const shown = working ? open : open && steps.length > 0
  const wasWorking = useRef(working)
  useEffect(() => {
    if (wasWorking.current && !working) setOpen(false)
    wasWorking.current = working
  }, [working])
  const text = messages.ai
  return (
    <div className={`e-ai-work${shown ? '' : ' is-closed'}`}>
      <button
        type="button"
        className="e-ai-work-head"
        aria-expanded={steps.length > 0 ? shown : undefined}
        onClick={() => setOpen((value) => !value)}
        disabled={steps.length === 0}
      >
        <AiMark state={working ? 'working' : 'idle'} />
        <span className={working ? 'e-ai-shimmer' : undefined}>
          {working ? label : interpolate(doneLabel, { seconds: String(seconds ?? 1) })}
        </span>
        {working ? (
          <span className="e-ai-elapsed e-num" role="timer" aria-live="off">
            {interpolate(text.seconds, { seconds: String(running) })}
          </span>
        ) : null}
        <span className="e-ai-work-grow" />
        {steps.length > 0 ? (
          <span className="e-ai-work-toggle">
            {shown ? text.hideSteps : plural(steps.length, text.showSteps)}
            {shown ? <CaretDown aria-hidden="true" /> : <CaretRight aria-hidden="true" />}
          </span>
        ) : null}
      </button>
      {shown && steps.length > 0 ? (
        <ol className="e-ai-steps">
          {steps.map((step) => (
            <li key={step} className="e-enter">
              <Check aria-hidden="true" />
              {step}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}

export function wordsShown(total: number, wordsPerSecond: number, elapsedMs: number): number {
  return Math.min(total, Math.max(1, Math.floor((elapsedMs * wordsPerSecond) / 1000)))
}

export function StreamText({
  text,
  wordsPerSecond = 30,
  onDone,
}: {
  text: string
  wordsPerSecond?: number
  onDone?: () => void
}) {
  const words = wordsOf(text)
  const [count, setCount] = useState(() => (prefersReducedMotion() ? words.length : 0))
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (prefersReducedMotion()) {
      setCount(words.length)
      done.current?.()
      return
    }
    setCount(0)
    const startedAt = Date.now()
    const id = setInterval(() => {
      const shown = wordsShown(words.length, wordsPerSecond, Date.now() - startedAt)
      setCount(shown)
      if (shown >= words.length) {
        clearInterval(id)
        done.current?.()
      }
    }, 1000 / wordsPerSecond)
    return () => clearInterval(id)
  }, [words.length, wordsPerSecond])
  const streaming = count < words.length
  return (
    <span className={streaming ? 'e-ai-caret' : undefined}>
      <span className="e-visually-hidden">{text}</span>
      <span aria-hidden="true">{words.slice(0, count).join(' ')}</span>
    </span>
  )
}

export function AiTag({ children }: { children: ReactNode }) {
  return <span className="e-chip e-ai-tag">{children}</span>
}

export function AiMarkIcon({ className }: { className?: string; 'aria-hidden'?: 'true' }) {
  return <AiMark className={className} />
}

const rollOutMs = 140
const rollInMs = 180

export function RollNumber({ value, children }: { value: number; children: ReactNode }) {
  const [shown, setShown] = useState({ value, children })
  const [leaving, setLeaving] = useState<ReactNode | null>(null)
  useEffect(() => {
    if (value === shown.value) return
    if (prefersReducedMotion()) {
      setShown({ value, children })
      return
    }
    setLeaving(shown.children)
    setShown({ value, children })
    const id = setTimeout(() => setLeaving(null), rollOutMs + rollInMs)
    return () => clearTimeout(id)
  }, [value, children, shown])
  return (
    <span className="e-roll">
      {leaving !== null ? (
        <span className="e-roll-out" aria-hidden="true">
          {leaving}
        </span>
      ) : null}
      <span key={shown.value} className={leaving !== null ? 'e-roll-in' : undefined}>
        {shown.children}
      </span>
    </span>
  )
}
