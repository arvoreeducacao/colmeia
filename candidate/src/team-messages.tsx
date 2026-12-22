import { ChatCircleText } from '@phosphor-icons/react'
import { useState } from 'react'
import type { TeamMessage } from './api.js'
import { formatLocale, say } from './i18n.js'

const messageTime = (at: string) =>
  new Date(at).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })

export function TeamMessages({
  messages,
  initialOpen = false,
}: {
  messages: readonly TeamMessage[]
  initialOpen?: boolean
}) {
  const [open, setOpen] = useState(initialOpen)
  const shown = open ? messages : messages.slice(-1)
  return (
    <div className="c-messages" role="log" aria-label={say('Mensagens do time', 'Messages from the team')}>
      {shown.map((message) => (
        <div key={message.id} className="c-message">
          <p className="c-message-head">
            <ChatCircleText size={16} aria-hidden="true" />
            <b>{message.authorName ?? say('Time da Árvore', 'Árvore team')}</b>
            <time dateTime={message.createdAt}>{messageTime(message.createdAt)}</time>
          </p>
          <p className="c-message-text">{message.text}</p>
        </div>
      ))}
      {messages.length > 1 ? (
        <button
          type="button"
          className="e-btn c-message-more"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open
            ? say('Mostrar só a última mensagem', 'Show only the last message')
            : say(`Ver as ${messages.length} mensagens`, `Show all ${messages.length} messages`)}
        </button>
      ) : null}
    </div>
  )
}
