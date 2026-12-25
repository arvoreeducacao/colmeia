import type { ReactNode } from 'react'
import { Bone, Lines, lineWidth, NameBones, nameWidth, slots } from './bone.js'
import { Framed, type SkeletonFrame } from './skeleton-frame.js'

export { Bone } from './bone.js'

export const skeletonShapes = [
  'table',
  'cards',
  'chart',
  'person',
  'plan',
  'detail',
  'form',
  'sections',
  'shell',
  'list',
  'rows',
  'stat',
  'results',
  'thread',
  'panels',
  'split',
  'groups',
  'switches',
  'editor',
  'lesson',
  'steps',
] as const

export type SkeletonShape = (typeof skeletonShapes)[number]

export type SkeletonOptions = SkeletonFrame & {
  rows?: number
  columns?: number
  avatar?: boolean
}

type Bones = { rows: number; columns: number; avatar: boolean }

const defaultRows: Partial<Record<SkeletonShape, number>> = {
  form: 4,
  sections: 3,
  detail: 3,
  groups: 3,
  steps: 4,
}

const defaultColumns: Partial<Record<SkeletonShape, number>> = { table: 4, form: 1 }

function TableBones({ rows, columns, avatar }: Bones) {
  const facts = slots(columns - 1, 'fact')
  const template = { gridTemplateColumns: `minmax(0, 2fr) repeat(${facts.length}, minmax(0, 1fr))` }
  return (
    <span className="sk-table">
      <span className="sk-table-head" style={template}>
        <Bone width="72px" height={8} />
        {facts.map((fact) => (
          <Bone key={fact} width="56px" height={8} />
        ))}
      </span>
      {slots(rows, 'row').map((row, index) => (
        <span key={row} className="sk-table-row" style={template}>
          <NameBones index={index} avatar={avatar} />
          {facts.map((fact, column) => (
            <Bone key={fact} width={lineWidth(index + column + 1)} className="sk-table-fact" />
          ))}
        </span>
      ))}
    </span>
  )
}

function RowsBones({ rows, avatar }: Bones) {
  return (
    <span className="sk-rows">
      {slots(rows, 'row').map((row, index) => (
        <span key={row} className="sk-rows-item">
          <NameBones index={index} avatar={avatar} />
          <Bone width="84px" />
        </span>
      ))}
    </span>
  )
}

function GroupsBones({ rows, avatar }: Bones) {
  return (
    <span className="sk-groups">
      {slots(rows, 'group').map((group, index) => (
        <span key={group} className="sk-group">
          <Bone width={nameWidth(index)} height={14} />
          <span className="sk-rows">
            {slots(index === 0 ? 3 : 2, 'row').map((row, line) => (
              <span key={row} className="sk-rows-item">
                <NameBones index={index + line} avatar={avatar} />
                <Bone width="84px" />
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  )
}

function CardBones({ rows }: { rows: number }) {
  return (
    <span className="sk-cards">
      {slots(rows, 'card').map((card, index) => (
        <span key={card} className="sk-card">
          <NameBones index={index} avatar />
        </span>
      ))}
    </span>
  )
}

function ChartBones() {
  return (
    <span className="sk-chart">
      {[1, 3, 5].map((nodes) => (
        <span key={nodes} className="sk-chart-level">
          {slots(nodes, 'node').map((node) => (
            <span key={node} className="sk-node" />
          ))}
        </span>
      ))}
    </span>
  )
}

function TextBones({ rows }: { rows: number }) {
  return (
    <span className="sk-detail">
      {slots(rows, 'part').map((part, index) => (
        <span key={part} className="sk-detail-part">
          <Bone width={nameWidth(index)} height={14} />
          <Lines count={index === 0 ? 4 : 3} start={index * 2} />
        </span>
      ))}
    </span>
  )
}

function PanelsBones() {
  return (
    <span className="sk-panels">
      <span className="sk-panel">
        <Bone width="140px" height={14} />
        <Lines count={4} />
      </span>
      <span className="sk-panel">
        <Bone width="112px" height={14} />
        <Lines count={3} start={3} />
      </span>
    </span>
  )
}

function SplitBones({ rows }: { rows: number }) {
  return (
    <span className="sk-split">
      <span className="sk-split-list">
        {slots(rows, 'item').map((item, index) => (
          <span key={item} className="sk-split-item">
            <NameBones index={index} />
          </span>
        ))}
      </span>
      <span className="sk-split-main">
        <Bone width="min(280px, 80%)" height={20} />
        <Lines count={4} />
        <Lines count={3} start={3} />
      </span>
    </span>
  )
}

function FieldBones() {
  return (
    <span className="sk-field">
      <Bone width="112px" height={10} />
      <span className="sk-input" />
    </span>
  )
}

function FormBones({ rows, columns }: Bones) {
  return (
    <span className={columns > 1 ? 'sk-form is-wide' : 'sk-form'}>
      {slots(rows, 'field').map((field) => (
        <FieldBones key={field} />
      ))}
      <span className="sk-button" />
    </span>
  )
}

function SectionsBones({ rows }: { rows: number }) {
  return (
    <span className="sk-sections">
      {slots(rows, 'section').map((section, index) => (
        <span key={section} className="sk-section">
          <span className="sk-section-about">
            <Bone width="144px" height={14} />
            <Lines count={2} start={index} />
          </span>
          <span className="sk-section-fields">
            {slots(index === 1 ? 1 : 2, 'field').map((field) => (
              <FieldBones key={field} />
            ))}
          </span>
        </span>
      ))}
    </span>
  )
}

function EditorBones({ rows }: { rows: number }) {
  return (
    <span className="sk-editor">
      <span className="sk-groups">
        {slots(rows, 'group').map((group, index) => (
          <span key={group} className="sk-group">
            <Bone width={nameWidth(index)} height={14} />
            <FieldBones />
            <FieldBones />
          </span>
        ))}
      </span>
      <span className="sk-editor-preview">
        <Bone width="160px" height={14} />
        <span className="sk-editor-page" />
      </span>
    </span>
  )
}

function SwitchesBones({ rows }: { rows: number }) {
  return (
    <span className="sk-switches">
      {slots(rows, 'row').map((row, index) => (
        <span key={row} className="sk-switch-row">
          <span className="sk-lines">
            <Bone width={nameWidth(index)} height={14} />
            <Bone width={lineWidth(index)} />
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
      {slots(4, 'room').map((room) => (
        <span key={room} className="sk-room">
          <Bone width="96px" height={10} />
          <span className="sk-desks">
            {slots(6, 'desk').map((desk) => (
              <span key={desk} className="sk-desk" />
            ))}
          </span>
        </span>
      ))}
    </span>
  )
}

function ListBones({ rows }: { rows: number }) {
  return (
    <span className="sk-list">
      {slots(rows, 'row').map((row, index) => (
        <span key={row} className="sk-list-row">
          <Bone width="64%" height={8} />
          <Bone width={nameWidth(index)} />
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
      {slots(6, 'question').map((question, index) => (
        <span key={question} className="sk-result-row">
          <NameBones index={index} />
          <span className="sk-lines">
            <span className="sk-result-bar" />
            <Bone width="70%" height={8} />
          </span>
          <Bone width="40px" height={16} />
        </span>
      ))}
    </span>
  )
}

function ShellBones() {
  return (
    <span className="sk-shell">
      <span className="sk-shell-side">
        <span className="sk-shell-brand">
          <Bone width="96px" height={14} />
        </span>
        <span className="sk-input" />
        {slots(8, 'link').map((link, index) => (
          <Bone key={link} width={lineWidth(index)} />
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
      <span className="sk-bubble">
        <Bone width="112px" height={8} />
        <Lines count={3} start={2} />
      </span>
      <span className="sk-bubble sk-bubble-end">
        <Bone width="96px" height={8} />
        <Lines count={2} start={4} />
      </span>
      <span className="sk-area" />
      <span className="sk-button sk-button-end" />
    </span>
  )
}

function LessonBones() {
  return (
    <span className="sk-lesson">
      <Bone width="min(360px, 80%)" height={26} />
      <Lines count={4} />
      <Lines count={3} start={3} />
      <span className="sk-button" />
    </span>
  )
}

function StepsBones({ rows }: { rows: number }) {
  return (
    <span className="sk-steps">
      <span className="sk-steps-list">
        {slots(rows, 'step').map((step, index) => (
          <span key={step} className="sk-steps-item">
            <NameBones index={index} avatar />
          </span>
        ))}
      </span>
      <span className="sk-steps-main">
        <Bone width="min(320px, 80%)" height={26} />
        <Bone width="min(420px, 100%)" height={12} />
        <span className="sk-area" />
      </span>
    </span>
  )
}

function shapeBones(shape: SkeletonShape, options: Bones): ReactNode {
  if (shape === 'table') return <TableBones {...options} />
  if (shape === 'rows') return <RowsBones {...options} />
  if (shape === 'cards') return <CardBones rows={options.rows} />
  if (shape === 'chart') return <ChartBones />
  if (shape === 'person') return <PanelsBones />
  if (shape === 'panels') return <PanelsBones />
  if (shape === 'plan') return <PlanBones />
  if (shape === 'shell') return <ShellBones />
  if (shape === 'form') return <FormBones {...options} />
  if (shape === 'sections') return <SectionsBones rows={options.rows} />
  if (shape === 'list') return <ListBones rows={options.rows} />
  if (shape === 'stat') return <StatBones />
  if (shape === 'results') return <ResultsBones />
  if (shape === 'thread') return <ThreadBones />
  if (shape === 'split') return <SplitBones rows={options.rows} />
  if (shape === 'groups') return <GroupsBones {...options} />
  if (shape === 'switches') return <SwitchesBones rows={options.rows} />
  if (shape === 'editor') return <EditorBones rows={options.rows} />
  if (shape === 'lesson') return <LessonBones />
  if (shape === 'steps') return <StepsBones rows={options.rows} />
  return <TextBones rows={options.rows} />
}

export function Skeleton({
  shape,
  label,
  rows = defaultRows[shape] ?? 6,
  columns = defaultColumns[shape] ?? 1,
  avatar = false,
  heading = shape === 'person' ? 'avatar' : false,
  ...frame
}: SkeletonOptions & { shape: SkeletonShape; label: string }) {
  return (
    <div className={`sk sk-${shape}-wrap`} role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{label}</span>
      <span className="sk-bones" aria-hidden="true">
        <Framed heading={heading} {...frame}>
          {shapeBones(shape, { rows, columns, avatar })}
        </Framed>
      </span>
    </div>
  )
}
