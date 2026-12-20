import type { CSSProperties, ReactNode } from 'react'

export const skeletonShapes = [
  'table',
  'cards',
  'chart',
  'person',
  'plan',
  'detail',
  'form',
  'shell',
  'list',
  'stat',
  'results',
  'thread',
  'panels',
  'split',
  'groups',
  'switches',
  'editor',
] as const

export type SkeletonShape = (typeof skeletonShapes)[number]

export function Bone({
  width,
  height,
  round,
  className,
}: {
  width?: string
  height?: number
  round?: boolean
  className?: string
}) {
  const style: CSSProperties = {}
  if (width) style.width = width
  if (height) style.height = `${height}px`
  const base = round ? 'sk-bone sk-round' : 'sk-bone'
  return <i className={className ? `${base} ${className}` : base} style={style} />
}

const lineWidths = ['92%', '78%', '86%', '64%', '88%', '72%']

function slots(count: number, name: string): string[] {
  return Array.from({ length: count }, (_, index) => `${name}-${index}`)
}

function Lines({ count, start = 0 }: { count: number; start?: number }) {
  return (
    <span className="sk-lines">
      {slots(count, 'index').map((indexKey, index) => (
        <Bone key={indexKey} width={lineWidths[(index + start) % lineWidths.length]} />
      ))}
    </span>
  )
}

function TableBones({ rows }: { rows: number }) {
  return (
    <span className="sk-table">
      <span className="sk-table-head">
        <Bone width="18%" height={8} />
        <Bone width="60%" height={8} />
        <Bone width="50%" height={8} />
      </span>
      {slots(rows, 'index').map((indexKey, index) => (
        <span key={indexKey} className="sk-table-row">
          <Bone round />
          <span className="sk-table-who">
            <Bone width={lineWidths[index % lineWidths.length]} />
            <Bone width="46%" height={8} />
          </span>
          <Bone width="80%" />
          <Bone width="60%" />
        </span>
      ))}
    </span>
  )
}

function CardBones({ count }: { count: number }) {
  return (
    <span className="sk-cards">
      {slots(count, 'index').map((indexKey, index) => (
        <span key={indexKey} className="sk-card">
          <Bone round />
          <span className="sk-card-text">
            <Bone width={lineWidths[index % lineWidths.length]} />
            <Bone width="58%" height={8} />
          </span>
        </span>
      ))}
    </span>
  )
}

function ChartBones() {
  return (
    <span className="sk-chart">
      <span className="sk-chart-level">
        <span className="sk-node" />
      </span>
      <span className="sk-chart-level">
        <span className="sk-node" />
        <span className="sk-node" />
        <span className="sk-node" />
      </span>
      <span className="sk-chart-level">
        <span className="sk-node" />
        <span className="sk-node" />
        <span className="sk-node" />
        <span className="sk-node" />
        <span className="sk-node" />
      </span>
    </span>
  )
}

function PersonBones() {
  return (
    <span className="sk-person">
      <span className="sk-person-head">
        <i className="sk-bone sk-avatar-lg" />
        <span className="sk-lines">
          <Bone width="38%" height={14} />
          <Bone width="24%" />
        </span>
      </span>
      <span className="sk-person-body">
        <span className="sk-panel">
          <Bone width="30%" height={10} />
          <Lines count={4} />
        </span>
        <span className="sk-panel">
          <Bone width="40%" height={10} />
          <Lines count={3} start={2} />
        </span>
      </span>
    </span>
  )
}

function PanelsBones() {
  return (
    <span className="sk-panels">
      <span className="sk-panel">
        <Bone width="30%" height={10} />
        <Lines count={3} />
      </span>
      <span className="sk-panel">
        <Bone width="26%" height={10} />
        <Lines count={2} start={3} />
      </span>
    </span>
  )
}

function SplitBones({ rows }: { rows: number }) {
  return (
    <span className="sk-split">
      <span className="sk-split-list">
        {slots(rows, 'item').map((itemKey, index) => (
          <span key={itemKey} className="sk-split-item">
            <Bone width={lineWidths[index % lineWidths.length]} height={10} />
            <Bone width="48%" height={8} />
          </span>
        ))}
      </span>
      <span className="sk-split-main">
        <Bone width="32%" height={16} />
        <Lines count={4} />
        <Lines count={3} start={3} />
      </span>
    </span>
  )
}

function GroupsBones({ count }: { count: number }) {
  return (
    <span className="sk-groups">
      {slots(count, 'group').map((groupKey, index) => (
        <span key={groupKey} className="sk-group">
          <Bone width="180px" height={14} />
          <Bone width={lineWidths[(index + 1) % lineWidths.length]} height={8} />
          <span className="sk-group-rows">
            {slots(index === 0 ? 3 : 2, 'row').map((rowKey, row) => (
              <span key={rowKey} className="sk-group-row">
                <Bone width={lineWidths[(index + row) % lineWidths.length]} />
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  )
}

function EditorBones({ count }: { count: number }) {
  return (
    <span className="sk-editor">
      <GroupsBones count={count} />
      <span className="sk-editor-preview">
        <Bone width="40%" height={12} />
        <span className="sk-editor-page" />
      </span>
    </span>
  )
}

function SwitchesBones({ rows }: { rows: number }) {
  return (
    <span className="sk-switches">
      <span className="sk-lines sk-switches-head">
        <Bone width="200px" height={14} />
        <Bone width="48%" height={8} />
      </span>
      {slots(rows, 'row').map((rowKey, index) => (
        <span key={rowKey} className="sk-switch-row">
          <span className="sk-lines">
            <Bone width="220px" height={12} />
            <Bone width={lineWidths[index % lineWidths.length]} />
            <Bone width="58%" />
          </span>
          <span className="sk-switch" />
        </span>
      ))}
    </span>
  )
}

function PlanBones() {
  return (
    <span className="sk-plan">
      {slots(4, 'room').map((roomKey) => (
        <span key={roomKey} className="sk-room">
          <Bone width="40%" height={8} />
          <span className="sk-desks">
            {slots(6, 'desk').map((deskKey) => (
              <span key={deskKey} className="sk-desk" />
            ))}
          </span>
        </span>
      ))}
    </span>
  )
}

function DetailBones() {
  return (
    <span className="sk-detail">
      <span className="sk-strip">
        <span className="sk-tile" />
        <span className="sk-tile" />
        <span className="sk-tile" />
        <span className="sk-tile" />
      </span>
      <span className="sk-panel">
        <Bone width="28%" height={10} />
        <Lines count={4} />
      </span>
      <span className="sk-panel">
        <Bone width="22%" height={10} />
        <Lines count={3} start={3} />
      </span>
    </span>
  )
}

export const defaultFormFields = 4

function FormBones({ fields }: { fields: number }) {
  return (
    <span className="sk-form">
      <Bone width="46%" height={14} />
      {slots(fields, 'field').map((fieldKey) => (
        <span key={fieldKey} className="sk-field">
          <Bone width="22%" height={8} />
          <span className="sk-input" />
        </span>
      ))}
      <span className="sk-button" />
    </span>
  )
}

function ListBones({ rows }: { rows: number }) {
  return (
    <span className="sk-list">
      {slots(rows, 'index').map((indexKey, index) => (
        <span key={indexKey} className="sk-list-row">
          <Bone width="64%" height={8} />
          <Bone width={lineWidths[index % lineWidths.length]} />
        </span>
      ))}
    </span>
  )
}

function StatBones() {
  return (
    <span className="sk-stat">
      <Bone width="96px" height={26} />
      <Bone width="52%" height={8} />
      <Bone width="38%" height={8} />
    </span>
  )
}

function ResultsBones() {
  return (
    <span className="sk-results">
      <span className="sk-results-main">
        <span className="sk-lines">
          <Bone width="34%" height={12} />
          <Bone width="52%" height={8} />
        </span>
        <span className="sk-strip sk-results-strip">
          <span className="sk-tile" />
          <span className="sk-tile" />
          <span className="sk-tile" />
        </span>
        {slots(6, 'question').map((questionKey, index) => (
          <span key={questionKey} className="sk-result-row">
            <span className="sk-lines">
              <Bone width={lineWidths[index % lineWidths.length]} />
              <Bone width="30%" height={8} />
            </span>
            <span className="sk-lines">
              <span className="sk-result-bar" />
              <Bone width="70%" height={8} />
            </span>
            <Bone width="40px" height={16} />
          </span>
        ))}
      </span>
      <span className="sk-results-side">
        <Bone width="30%" height={8} />
        {slots(6, 'group').map((groupKey, index) => (
          <span key={groupKey} className="sk-result-group">
            <Bone width={lineWidths[(index + 2) % lineWidths.length]} />
            <Bone width="48%" height={8} />
          </span>
        ))}
      </span>
    </span>
  )
}

function ShellBones() {
  return (
    <span className="sk-shell">
      <span className="sk-shell-side">
        <Bone width="58%" height={14} />
        <span className="sk-input" />
        {slots(8, 'index').map((indexKey, index) => (
          <Bone key={indexKey} width={lineWidths[index % lineWidths.length]} />
        ))}
      </span>
      <span className="sk-shell-main">
        <span className="sk-shell-top">
          <Bone width="22%" height={14} />
        </span>
        <span className="sk-shell-body" />
      </span>
    </span>
  )
}

function ThreadBones() {
  return (
    <span className="sk-thread">
      <span className="sk-thread-main">
        <span className="sk-panel">
          <Bone width="24%" height={10} />
          <Lines count={3} />
        </span>
        <span className="sk-bubble">
          <Bone width="30%" height={8} />
          <Lines count={2} start={2} />
        </span>
        <span className="sk-bubble sk-bubble-end">
          <Bone width="26%" height={8} />
          <Lines count={2} start={4} />
        </span>
        <span className="sk-panel">
          <Bone width="32%" height={10} />
          <span className="sk-area" />
          <span className="sk-button sk-button-end" />
        </span>
      </span>
      <span className="sk-thread-side">
        {slots(3, 'box').map((boxKey, index) => (
          <span key={boxKey} className="sk-panel">
            <Bone width="40%" height={10} />
            <Lines count={2} start={index} />
          </span>
        ))}
      </span>
    </span>
  )
}

function bones(shape: SkeletonShape, rows: number | undefined): ReactNode {
  if (shape === 'form') return <FormBones fields={rows ?? defaultFormFields} />
  return shapeBones(shape, rows ?? 6)
}

function shapeBones(shape: SkeletonShape, rows: number): ReactNode {
  if (shape === 'table') return <TableBones rows={rows} />
  if (shape === 'cards') return <CardBones count={rows} />
  if (shape === 'chart') return <ChartBones />
  if (shape === 'person') return <PersonBones />
  if (shape === 'plan') return <PlanBones />
  if (shape === 'shell') return <ShellBones />
  if (shape === 'list') return <ListBones rows={rows} />
  if (shape === 'stat') return <StatBones />
  if (shape === 'results') return <ResultsBones />
  if (shape === 'thread') return <ThreadBones />
  if (shape === 'panels') return <PanelsBones />
  if (shape === 'split') return <SplitBones rows={rows} />
  if (shape === 'groups') return <GroupsBones count={rows} />
  if (shape === 'switches') return <SwitchesBones rows={rows} />
  if (shape === 'editor') return <EditorBones count={rows} />
  return <DetailBones />
}

export function Skeleton({ shape, label, rows }: { shape: SkeletonShape; label: string; rows?: number }) {
  return (
    <div className={`sk sk-${shape}-wrap`} role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{label}</span>
      <span className="sk-bones" aria-hidden="true">
        {bones(shape, rows)}
      </span>
    </div>
  )
}
