import type { CSSProperties } from 'react'
import { flowKindSchema } from './api.js'
import { messages } from './messages.js'

const ruleSlots = ['starts', 'counts', 'approves', 'board']
const stepWidths = ['62%', '48%', '70%', '54%', '44%', '58%']

function Bone({ width, height = 10 }: { width: string; height?: number }) {
  const style: CSSProperties = { width, height }
  return <span className="sk-bone" style={style} />
}

function EditorBones() {
  return (
    <span className="sk-bones sg-bones">
      <span className="sg-bones-head">
        <Bone width="56px" height={8} />
        <Bone width="120px" height={16} />
      </span>
      <span className="sg-bones-rules">
        {ruleSlots.map((slot) => (
          <span key={slot} className="sg-bones-field">
            <Bone width="46%" height={8} />
            <span className="sk-input" />
          </span>
        ))}
      </span>
      <span className="sg-bones-steps">
        {stepWidths.map((width) => (
          <span key={width} className="sg-bones-step">
            <Bone width="72%" />
            <span className="sg-bones-lines">
              <Bone width={width} />
              <Bone width="40%" height={8} />
            </span>
            <Bone width="50%" />
            <Bone width="84%" />
          </span>
        ))}
      </span>
    </span>
  )
}

export function TemplateEditorLoading() {
  return (
    <div className="sk" role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.editor.loading}</span>
      <EditorBones />
    </div>
  )
}

export function FlowTemplatesLoading() {
  return (
    <div className="sg" role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <div className="sg-side" aria-hidden="true">
        <ul className="sg-list">
          {flowKindSchema.options.map((kind) => (
            <li key={kind}>
              <p className="sg-group">{messages.kinds[kind]}</p>
              <span className="sk-bones sg-bones-item">
                <Bone width="58%" />
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="sg-main">
        <EditorBones />
      </div>
    </div>
  )
}
