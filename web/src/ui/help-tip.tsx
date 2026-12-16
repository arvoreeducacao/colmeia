import { Question } from '@phosphor-icons/react'
import { useId } from 'react'

export function HelpTip({
  label,
  text,
  align = 'center',
  side = 'above',
}: {
  label: string
  text: string
  align?: 'center' | 'end'
  side?: 'above' | 'below'
}) {
  const id = useId()
  return (
    <span
      className={['e-help', align === 'end' ? 'e-help-end' : '', side === 'below' ? 'e-help-below' : '']
        .filter(Boolean)
        .join(' ')}
    >
      <button type="button" className="e-help-button" aria-label={label} aria-describedby={id}>
        <Question aria-hidden="true" />
      </button>
      <span role="tooltip" id={id} className="e-help-tip">
        {text}
      </span>
    </span>
  )
}
