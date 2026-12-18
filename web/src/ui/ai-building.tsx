import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { interpolate } from '../i18n/format.js'
import { AiMark, useElapsed } from './ai.js'
import { messages } from './messages.js'

export type AiBuildingBlock =
  | { kind: 'heading'; width?: number }
  | { kind: 'text'; lines: number }
  | { kind: 'field'; height: number }
  | { kind: 'chips'; count: number }
  | { kind: 'row'; count: number }
  | { kind: 'head'; control: number }

export type AiBuildingSection = {
  key: string
  numbered?: boolean
  blocks: readonly AiBuildingBlock[]
}

const lineWidths = [100, 94, 97, 72, 88, 60] as const

function lineWidth(index: number, total: number): number {
  if (index === total - 1 && total > 1) return 58
  return lineWidths[index % lineWidths.length] ?? 100
}

function Block({ block, order }: { block: AiBuildingBlock; order: number }) {
  const style = { '--i': order } as CSSProperties
  if (block.kind === 'heading') {
    return (
      <span className="e-ai-build-bone is-heading" style={{ ...style, width: `${block.width ?? 46}%` }} />
    )
  }
  if (block.kind === 'head') {
    return (
      <span className="e-ai-build-split">
        <span className="e-ai-build-lines">
          <span className="e-ai-build-bone is-heading" style={{ ...style, width: '34%' }} />
          <span className="e-ai-build-bone is-line" style={{ ...style, width: '22%' }} />
        </span>
        <span className="e-ai-build-bone is-control" style={{ ...style, width: `${block.control}px` }} />
      </span>
    )
  }
  if (block.kind === 'field') {
    return <span className="e-ai-build-bone is-field" style={{ ...style, height: `${block.height}px` }} />
  }
  if (block.kind === 'chips' || block.kind === 'row') {
    return (
      <span className={`e-ai-build-${block.kind === 'chips' ? 'chips' : 'row'}`}>
        {Array.from({ length: block.count }, (_, index) => (
          <span
            key={`${block.kind}-${String(index)}`}
            className={`e-ai-build-bone is-${block.kind === 'chips' ? 'chip' : 'line'}`}
            style={{ '--i': order + index * 0.25 } as CSSProperties}
          />
        ))}
      </span>
    )
  }
  return (
    <span className="e-ai-build-lines">
      {Array.from({ length: block.lines }, (_, index) => (
        <span
          key={`line-${String(index)}`}
          className="e-ai-build-bone is-line"
          style={{ '--i': order + index * 0.35, width: `${lineWidth(index, block.lines)}%` } as CSSProperties}
        />
      ))}
    </span>
  )
}

export function buildingOrder(sections: readonly AiBuildingSection[], offset = 0): number[][] {
  let order = offset
  return sections.map((section) =>
    section.blocks.map(() => {
      const current = order
      order += 1
      return current
    }),
  )
}

export function AiBuildingSections({
  sections,
  offset = 0,
}: {
  sections: readonly AiBuildingSection[]
  offset?: number
}) {
  const orders = buildingOrder(sections, offset)
  return (
    <ol className="e-ai-build-sections" aria-hidden="true">
      {sections.map((section, sectionIndex) => (
        <li
          key={section.key}
          className={`e-ai-build-section${section.numbered ? ' is-numbered' : ''}`}
          style={{ '--i': orders[sectionIndex]?.[0] ?? 0 } as CSSProperties}
        >
          {section.numbered ? <span className="e-ai-build-number">{sectionIndex + 1}</span> : null}
          <span className="e-ai-build-body">
            {section.blocks.map((block, blockIndex) => (
              <Block
                key={`${section.key}-${String(blockIndex)}`}
                block={block}
                order={orders[sectionIndex]?.[blockIndex] ?? 0}
              />
            ))}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function AiBuilding({
  label,
  startedAt,
  sections,
}: {
  label: string
  startedAt?: number | null
  sections: readonly AiBuildingSection[]
}) {
  const [opened] = useState(() => Date.now())
  const seconds = useElapsed(startedAt ?? opened)
  return (
    <section className="e-ai-build" aria-label={label}>
      <div className="e-ai-build-head">
        <AiMark state="working" />
        <span className="e-ai-shimmer" role="status">
          {label}
        </span>
        <span className="e-ai-elapsed e-num" role="timer" aria-live="off">
          {interpolate(messages.ai.seconds, { seconds: String(seconds) })}
        </span>
      </div>
      <AiBuildingSections sections={sections} />
    </section>
  )
}

export function useArrival(building: boolean): boolean {
  const was = useRef(building)
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    if (was.current && !building) setArrived(true)
    was.current = building
  }, [building])
  return arrived
}
