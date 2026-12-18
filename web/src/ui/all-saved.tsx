import { CheckCircle } from '@phosphor-icons/react'
import { messages } from './messages.js'

export function AllSaved() {
  return (
    <p className="e-all-saved" role="status">
      <CheckCircle weight="fill" aria-hidden="true" />
      {messages.allSaved}
    </p>
  )
}
