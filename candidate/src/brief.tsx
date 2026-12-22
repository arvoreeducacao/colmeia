import type { ReactNode } from 'react'
import './brief.css'

type Item = { text: string; children: List[] }
type List = { kind: 'list'; ordered: boolean; start: number; items: Item[] }
type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | List

const FENCE = /^\s*```/
const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/
const BULLET = /^(\s*)(?:[-*+]|(\d{1,3})[.)])\s+(.*)$/
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/
const WRAPPED_LINE = 60

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim())

const joinLine = (text: string, line: string) => {
  const last = text.slice(text.lastIndexOf('\n') + 1)
  return `${text}${last.length >= WRAPPED_LINE ? ' ' : '\n'}${line.trim()}`
}

function readList(lines: readonly string[], from: number): { list: List; next: number } {
  const first = BULLET.exec(lines[from] ?? '') as RegExpExecArray
  const indent = (first[1] ?? '').length
  const list: List = {
    kind: 'list',
    ordered: first[2] !== undefined,
    start: Number(first[2] ?? 1),
    items: [],
  }
  let at = from
  while (at < lines.length) {
    const line = lines[at] as string
    const last = list.items.at(-1)
    if (!line.trim()) {
      const following = lines[at + 1] ?? ''
      const more = BULLET.exec(following)
      if (!more || (more[1] ?? '').length < indent) break
      if ((more[1] ?? '').length === indent && (more[2] !== undefined) !== list.ordered) break
      at += 1
      continue
    }
    const bullet = BULLET.exec(line)
    const depth = bullet ? (bullet[1] ?? '').length : line.length - line.trimStart().length
    if (bullet && depth > indent && last) {
      const nested = readList(lines, at)
      last.children.push(nested.list)
      at = nested.next
      continue
    }
    if (bullet) {
      if (depth < indent || (bullet[2] !== undefined) !== list.ordered) break
      list.items.push({ text: bullet[3] ?? '', children: [] })
    } else {
      if (!last || depth <= indent || last.children.length > 0 || FENCE.test(line)) break
      last.text = joinLine(last.text, line)
    }
    at += 1
  }
  return { list, next: at }
}

export function readBrief(text: string): Block[] {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const blocks: Block[] = []
  let at = 0
  while (at < lines.length) {
    const line = lines[at] as string
    if (!line.trim()) {
      at += 1
      continue
    }
    if (FENCE.test(line)) {
      const end = lines.findIndex((item, index) => index > at && FENCE.test(item))
      const close = end < 0 ? lines.length : end
      blocks.push({ kind: 'code', text: lines.slice(at + 1, close).join('\n') })
      at = close + 1
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: (heading[1] ?? '').length, text: heading[2] ?? '' })
      at += 1
      continue
    }
    if (line.includes('|') && TABLE_RULE.test(lines[at + 1] ?? '')) {
      const rows: string[][] = []
      let row = at + 2
      while (row < lines.length && (lines[row] as string).includes('|')) {
        rows.push(cells(lines[row] as string))
        row += 1
      }
      blocks.push({ kind: 'table', head: cells(line), rows })
      at = row
      continue
    }
    if (BULLET.test(line)) {
      const { list, next } = readList(lines, at)
      blocks.push(list)
      at = next
      continue
    }
    let paragraph = line.trim()
    at += 1
    while (at < lines.length) {
      const next = lines[at] as string
      if (!next.trim() || FENCE.test(next) || HEADING.test(next) || BULLET.test(next)) break
      paragraph = joinLine(paragraph, next)
      at += 1
    }
    blocks.push({ kind: 'paragraph', text: paragraph })
  }
  return blocks
}

const INLINE =
  /(`+)(.+?)(?<!`)\1(?!`)|\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  let from = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > from) parts.push(text.slice(from, match.index))
    const [whole, , code, strong, emphasis, label, url] = match
    const key = match.index
    if (code !== undefined) parts.push(<code key={key}>{code.trim()}</code>)
    else if (strong !== undefined) parts.push(<strong key={key}>{inline(strong)}</strong>)
    else if (emphasis !== undefined) parts.push(<em key={key}>{inline(emphasis)}</em>)
    else
      parts.push(
        <a key={key} href={url} target="_blank" rel="noreferrer noopener">
          {label}
        </a>,
      )
    from = key + whole.length
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

const numbered = <T,>(items: readonly T[]) => items.map((item, index) => ({ item, key: `${index}` }))

function ListView({ list }: { list: List }) {
  const items = numbered(list.items).map(({ item, key }) => (
    <li key={key}>
      {inline(item.text)}
      {numbered(item.children).map((child) => (
        <ListView key={child.key} list={child.item} />
      ))}
    </li>
  ))
  return list.ordered ? <ol start={list.start}>{items}</ol> : <ul>{items}</ul>
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === 'heading')
    return block.level <= 2 ? <h3>{inline(block.text)}</h3> : <h4>{inline(block.text)}</h4>
  if (block.kind === 'paragraph') return <p>{inline(block.text)}</p>
  if (block.kind === 'code')
    return (
      <pre>
        <code>{block.text}</code>
      </pre>
    )
  if (block.kind === 'list') return <ListView list={block} />
  return (
    <div className="md-table">
      <table>
        <thead>
          <tr>
            {numbered(block.head).map(({ item, key }) => (
              <th key={key} scope="col">
                {inline(item)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {numbered(block.rows).map((row) => (
            <tr key={row.key}>
              {numbered(row.item).map(({ item, key }) => (
                <td key={key}>{inline(item)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function BriefSummary({ text }: { text: string }) {
  const paragraphs = readBrief(text).filter((block) => block.kind === 'paragraph')
  const chosen = paragraphs.find((block) => !block.text.startsWith('**')) ?? paragraphs[0]
  return chosen ? <>{inline(chosen.text)}</> : null
}

export function BriefText({ text, titled = false }: { text: string; titled?: boolean }) {
  const blocks = readBrief(text)
  const [first] = blocks
  const shown = titled && first?.kind === 'heading' && first.level === 1 ? blocks.slice(1) : blocks
  return (
    <div className="md">
      {numbered(shown).map(({ item, key }) => (
        <BlockView key={key} block={item} />
      ))}
    </div>
  )
}
