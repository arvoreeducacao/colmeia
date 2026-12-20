import { ArrowSquareOut } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { messages } from './messages.js'

const text = messages.inbox.links

export type MessageBlock =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'numbers'; items: string[] }

const bullet = /^\s*[-•*]\s+(.*)$/
const numbered = /^\s*\d{1,2}[.)]\s+(.*)$/

export function messageBlocks(value: string): MessageBlock[] {
  const blocks: MessageBlock[] = []
  const push = (kind: MessageBlock['kind'], line: string) => {
    const last = blocks.at(-1)
    if (kind === 'paragraph') {
      if (last?.kind === 'paragraph') last.lines.push(line)
      else blocks.push({ kind, lines: [line] })
      return
    }
    if (last?.kind === kind) last.items.push(line)
    else blocks.push({ kind, items: [line] })
  }
  let gap = true
  for (const raw of value.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      gap = true
      continue
    }
    const asBullet = bullet.exec(line)
    const asNumber = asBullet ? null : numbered.exec(line)
    if (asBullet?.[1]) push('bullets', asBullet[1])
    else if (asNumber?.[1]) push('numbers', asNumber[1])
    else if (gap || blocks.at(-1)?.kind !== 'paragraph') blocks.push({ kind: 'paragraph', lines: [line] })
    else push('paragraph', line)
    gap = false
  }
  return blocks
}

const urlPattern = /https?:\/\/[^\s<>"]+/g
const trailing = /[.,;:!?)\]}'"]+$/

export type LinkPart = { kind: 'text'; value: string } | { kind: 'link'; href: string; label: string }

function safeUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

export function linkLabel(url: URL, origin: string | null): string {
  if (origin && url.origin === origin) {
    if (url.pathname.startsWith('/public/admission/')) return text.admission
    return text.colmeia
  }
  return registrableDomain(url.hostname)
}

const secondLevel = new Set(['com', 'net', 'org', 'gov', 'edu', 'co', 'ac'])

export function registrableDomain(hostname: string): string {
  const labels = hostname.toLowerCase().split('.').filter(Boolean)
  if (labels.length <= 2 || /^[\d.]+$/.test(hostname)) return labels.join('.')
  const tld = labels[labels.length - 1] ?? ''
  const sld = labels[labels.length - 2] ?? ''
  const take = tld.length === 2 && secondLevel.has(sld) ? 3 : 2
  return labels.slice(-take).join('.')
}

export function linkParts(value: string, origin: string | null): LinkPart[] {
  const parts: LinkPart[] = []
  let at = 0
  for (const match of value.matchAll(urlPattern)) {
    const start = match.index ?? 0
    const found = match[0]
    const tail = trailing.exec(found)?.[0] ?? ''
    const href = found.slice(0, found.length - tail.length)
    const url = safeUrl(href)
    if (!url) continue
    if (start > at) parts.push({ kind: 'text', value: value.slice(at, start) })
    parts.push({ kind: 'link', href: url.href, label: linkLabel(url, origin) })
    at = start + href.length
  }
  if (at < value.length) parts.push({ kind: 'text', value: value.slice(at) })
  return parts
}

function currentOrigin(): string | null {
  return typeof window === 'undefined' ? null : window.location.origin
}

function Inline({ value }: { value: string }) {
  const parts = linkParts(value, currentOrigin())
  return (
    <>
      {parts.map((part, index) =>
        part.kind === 'text' ? (
          part.value
        ) : (
          <a
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed message never reorder
            key={index}
            className="rc-msg-link"
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            title={part.href}
          >
            {part.label}
            <ArrowSquareOut aria-hidden="true" />
            <span className="e-visually-hidden">{text.newTab}</span>
          </a>
        ),
      )}
    </>
  )
}

export function MessageText({ value }: { value: string }) {
  const blocks = messageBlocks(value)
  const out: ReactNode[] = blocks.map((block, index) => {
    if (block.kind === 'paragraph') {
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one fixed message never reorder
        <p key={index} className="rc-msg-p">
          {block.lines.map((line, lineIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed message never reorder
            <span key={lineIndex} className="rc-msg-line">
              <Inline value={line} />
            </span>
          ))}
        </p>
      )
    }
    const List = block.kind === 'bullets' ? 'ul' : 'ol'
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one fixed message never reorder
      <List key={index} className="rc-msg-list">
        {block.items.map((item, itemIndex) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: items of one fixed message never reorder
          <li key={itemIndex}>
            <Inline value={item} />
          </li>
        ))}
      </List>
    )
  })
  return <div className="rc-msg">{out}</div>
}
