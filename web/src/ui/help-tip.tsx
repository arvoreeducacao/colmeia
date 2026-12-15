import { Question } from '@phosphor-icons/react'
import { useId } from 'react'

export function HelpTip({ label, text }: { label: string; text: string }) {
  const id = useId()
  return (
    <span className="e-help">
      <button type="button" className="e-help-button" aria-label={label} aria-describedby={id}>
        <Question aria-hidden="true" />
      </button>
      <span role="tooltip" id={id} className="e-help-tip">
        {text}
      </span>
    </span>
  )
}
