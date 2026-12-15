import { Fragment } from 'react'
import { interpolate } from '../../i18n/format.js'
import type { Rich, Span } from './api.js'
import type { Tone } from './feedback.js'
import { messages } from './messages.js'

export type RichMode =
  | { kind: 'plain' }
  | { kind: 'hint' }
  | { kind: 'spot'; selected: readonly string[]; onToggle: (zone: string) => void }
  | { kind: 'revealed'; toneOf: (clue: number) => Tone }

export const plainMode: RichMode = { kind: 'plain' }

export function toSpans(value: Rich | undefined): Span[] {
  if (value === undefined) return []
  const list = Array.isArray(value) ? value : [value]
  return list.map((item) => (typeof item === 'string' ? { text: item } : item))
}

export function plainText(value: Rich | undefined): string {
  return toSpans(value)
    .map((span) => span.text)
    .join('')
}

export function withKeys<T>(items: readonly T[], text: (item: T) => string): { key: string; item: T }[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const base = text(item).slice(0, 24)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return { key: `${base}#${count}`, item }
  })
}

export function Pin({ n, tone = 'danger' }: { n: number; tone?: Tone }) {
  return (
    <span className={tone === 'safe' ? 'lr-pin lr-pin-safe' : 'lr-pin lr-pin-danger'}>
      <span className="e-visually-hidden">{interpolate(messages.lesson.clue, { n })}</span>
      <span aria-hidden="true">{n}</span>
    </span>
  )
}

function SpanView({ span, mode }: { span: Span; mode: RichMode }) {
  if (mode.kind === 'hint') return <b>{span.text}</b>
  if (mode.kind === 'spot' && span.zone) {
    const zone = span.zone
    const on = mode.selected.includes(zone)
    return (
      <button
        type="button"
        className={on ? 'lr-zone lr-zone-on' : 'lr-zone'}
        aria-pressed={on}
        onClick={() => mode.onToggle(zone)}
      >
        {span.text}
      </button>
    )
  }
  if (mode.kind === 'revealed' && span.clue !== undefined) {
    const tone = mode.toneOf(span.clue)
    return (
      <>
        <mark className={tone === 'safe' ? 'lr-mark lr-mark-safe' : 'lr-mark lr-mark-danger'}>
          {span.text}
        </mark>
        <Pin n={span.clue} tone={tone} />
      </>
    )
  }
  return <>{span.text}</>
}

export function RichText({ value, mode }: { value: Rich | undefined; mode: RichMode }) {
  if (value === undefined) return null
  const items = Array.isArray(value) ? value : [value]
  return withKeys(items, (item) => (typeof item === 'string' ? item : item.text)).map(({ key, item }) =>
    typeof item === 'string' ? (
      <Fragment key={key}>{item}</Fragment>
    ) : (
      <SpanView key={key} span={item} mode={mode} />
    ),
  )
}
