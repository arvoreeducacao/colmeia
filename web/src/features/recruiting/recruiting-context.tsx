import { CaretRight, Plus, WarningCircle } from '@phosphor-icons/react'
import { createContext, Fragment, type ReactNode, useContext } from 'react'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Skeleton, type SkeletonShape } from '../../ui/skeleton.js'
import { createHttpRecruitingClient, type RecruitingClient } from './api/client.js'
import { createMockRecruitingClient } from './api/mock.js'
import { messages } from './messages.js'

export type RecruitingSource = { client: RecruitingClient; example: boolean }

export function usesExampleData(mode: string | undefined, dev: boolean): boolean {
  if (mode === 'live') return false
  return mode === 'example' || dev
}

export function defaultRecruitingSource(mode: string | undefined, dev: boolean): RecruitingSource {
  return usesExampleData(mode, dev)
    ? { client: createMockRecruitingClient({ thinkingMs: 2400 }), example: true }
    : { client: createHttpRecruitingClient(), example: false }
}

const RecruitingContext = createContext<RecruitingSource>(
  defaultRecruitingSource(import.meta.env.VITE_RECRUITING_API, import.meta.env.DEV),
)

export function RecruitingProvider({ source, children }: { source: RecruitingSource; children: ReactNode }) {
  return <RecruitingContext.Provider value={source}>{children}</RecruitingContext.Provider>
}

export function useRecruiting(): RecruitingSource {
  return useContext(RecruitingContext)
}

export function ExampleDataTag() {
  const { example } = useRecruiting()
  if (!example) return null
  return (
    <span className="rc-example">
      <span className="e-chip">{messages.exampleData}</span>
      <HelpTip label={messages.exampleData} text={messages.exampleDataHelp} />
    </span>
  )
}

export type CrumbBone = { key: string; width: number }

export function LoadingTop({ crumbs }: { crumbs: readonly CrumbBone[] }) {
  return (
    <header className="e-top">
      <span className="rc-crumb" aria-hidden="true">
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.key}>
            {index > 0 ? <CaretRight /> : null}
            <i className="sk-bone rc-bone-crumb" style={{ width: `${crumb.width}px` }} />
          </Fragment>
        ))}
      </span>
      <ExampleDataTag />
    </header>
  )
}

const reviewCrumbs: readonly CrumbBone[] = [
  { key: 'opening', width: 76 },
  { key: 'candidate', width: 92 },
  { key: 'page', width: 104 },
]
const reviewLines = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'] as const
const reviewCriteria = ['first', 'second', 'third', 'fourth'] as const

export function ReviewLoading() {
  return (
    <>
      <LoadingTop crumbs={reviewCrumbs} />
      <div className="e-body rc-call" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-call-main" aria-hidden="true">
          <i className="sk-bone rc-bone-review-tabs" />
          <i className="sk-bone rc-bone-review-title" />
          <i className="sk-bone rc-bone-review-box" />
          <span className="rc-bone-review-lines">
            {reviewLines.map((line) => (
              <span key={line} className="rc-bone-review-line">
                <i className="sk-bone" />
                <i className="sk-bone" />
              </span>
            ))}
          </span>
        </div>
        <div className="rc-call-side" aria-hidden="true">
          <i className="sk-bone rc-bone-review-score" />
          {reviewCriteria.map((criterion) => (
            <span key={criterion} className="rc-bone-review-criterion">
              <i className="sk-bone" />
              <i className="sk-bone" />
            </span>
          ))}
        </div>
      </div>
    </>
  )
}

export function AgentMark() {
  return (
    <span className="rc-swarm" aria-hidden="true">
      <i className="rc-dot" />
      <i className="rc-dot" />
      <i className="rc-dot" />
    </span>
  )
}

export function Loading({ shape, rows }: { shape: SkeletonShape; rows?: number }) {
  return (
    <div className="rc-loading">
      <Skeleton shape={shape} label={messages.loading} rows={rows} />
    </div>
  )
}

const cardBones = ['first', 'second', 'third'] as const
const tagBones = ['kind', 'level', 'size'] as const

export function CardListBones({ intro, action }: { intro: string; action: string }) {
  return (
    <div className="e-body rc-scenarios">
      <div className="rc-scenarios-head">
        <p className="rc-box-note">{intro}</p>
        <Button variant="primary" size="sm" disabled>
          <Plus aria-hidden="true" />
          {action}
        </Button>
      </div>
      <div className="rc-card-list-loading" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <ul className="rc-scenario-list" aria-hidden="true">
          {cardBones.map((card) => (
            <li key={card} className="rc-card rc-scenario">
              <i className="sk-bone rc-bone-card-title" />
              <span className="rc-bone-tags">
                {tagBones.map((tag) => (
                  <i key={tag} className="sk-bone" />
                ))}
              </span>
              <i className="sk-bone rc-bone-line" />
              <i className="sk-bone rc-bone-line short" />
              <span className="rc-bone-actions">
                <i className="sk-bone" />
                <i className="sk-bone" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="e-body">
      <EmptyState
        icon={WarningCircle}
        title={messages.loadError.title}
        text={messages.loadError.text}
        action={<Button onClick={onRetry}>{messages.loadError.retry}</Button>}
      />
    </div>
  )
}
