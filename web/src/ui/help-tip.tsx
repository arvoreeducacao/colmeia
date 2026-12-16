import { Question } from '@phosphor-icons/react'
import { useId } from 'react'

export function HelpTip({
  label,
  text,
  align = 'center',
}: {
  label: string
  text: string
  align?: 'center' | 'end'
}) {
  const id = useId()
  return (
    <span className={align === 'end' ? 'e-help e-help-end' : 'e-help'}>
      <button type="button" className="e-help-button" aria-label={label} aria-describedby={id}>
        <Question aria-hidden="true" />
      </button>
      <span role="tooltip" id={id} className="e-help-tip">
        {text}
      </span>
    </span>
  )
}
