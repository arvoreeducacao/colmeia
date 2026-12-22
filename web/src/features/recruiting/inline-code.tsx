import { Fragment } from 'react'

export function InlineCode({ text }: { text: string }) {
  return text.split(/`([^`\n]+)`/).map((part, index) => {
    const key = `${index}-${part}`
    return index % 2 ? (
      <code key={key} className="rc-inline-code">
        {part}
      </code>
    ) : (
      <Fragment key={key}>{part}</Fragment>
    )
  })
}
