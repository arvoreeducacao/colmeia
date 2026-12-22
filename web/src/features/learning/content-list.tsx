import type { ReactNode } from 'react'
import { HelpTip } from '../../ui/help-tip.js'
import type { LessonKind } from './api.js'
import { buildMessages } from './build-messages.js'
import { KindIcon } from './icons.js'
import { byStage, itemFacts } from './stages.js'

export type ContentItem = {
  id: string
  title: string
  kind: LessonKind
  minutes: number | null
  day: number | null
  required: boolean
}

export function ContentList<T extends ContentItem>({
  type,
  items,
  title,
  aside,
}: {
  type: string
  items: readonly T[]
  title?: (item: T) => ReactNode
  aside: (item: T, position: { first: boolean; last: boolean }) => ReactNode
}) {
  return byStage(type, items).map(({ stage, items: own }, index) => (
    <section key={stage} className="mo-group" aria-labelledby={`lr-stage-${stage}`}>
      <h3 className="mo-group-title lr-type-title" id={`lr-stage-${stage}`}>
        {buildMessages.stages[stage]}
        {index === 0 && stage !== 'any' ? (
          <HelpTip label={buildMessages.daysHelpLabel} text={buildMessages.daysHelp} />
        ) : null}
      </h3>
      <ul className="mo-list">
        {own.map((item, position) => (
          <li key={item.id} className="mo-row lr-content-row">
            <KindIcon kind={item.kind} className="lr-content-icon" />
            <div className="mo-text">
              <h4 className="mo-title">{title ? title(item) : item.title}</h4>
              <p className="mo-muted">{itemFacts(item)}</p>
            </div>
            {aside(item, {
              first: (own[position - 1]?.day ?? null) !== item.day || position === 0,
              last: (own[position + 1]?.day ?? null) !== item.day || position === own.length - 1,
            })}
          </li>
        ))}
      </ul>
    </section>
  ))
}
