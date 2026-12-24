import type { ReactNode } from 'react'
import { Button } from './button.js'
import { TableEmpty } from './data-table.js'
import { messages } from './messages.js'

export function ListEmpty({
  title,
  text,
  onClear,
  clears = 'filters',
}: {
  title: ReactNode
  text?: string
  onClear?: () => void
  clears?: 'filters' | 'search'
}) {
  return (
    <div className="e-list-empty">
      <TableEmpty
        title={title}
        text={text}
        action={
          onClear ? (
            <Button size="sm" onClick={onClear}>
              {clears === 'search' ? messages.filters.clearSearch : messages.filters.clear}
            </Button>
          ) : null
        }
      />
    </div>
  )
}
