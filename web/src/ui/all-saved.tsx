import { DrawnCheck } from './drawn-check.js'
import { messages } from './messages.js'

export function AllSaved() {
  return (
    <p className="e-all-saved" role="status">
      <DrawnCheck />
      {messages.allSaved}
    </p>
  )
}
