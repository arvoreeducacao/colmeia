import { ChatText, LinkSimple, Paperclip, Phone, User } from '@phosphor-icons/react'
import type { CallCard, Card, ChatCard, EmailCard } from './api.js'
import { messages } from './messages.js'
import { Pin, plainText, type RichMode, RichText, withKeys } from './rich-text.js'

const avatarPalette = ['#4a58c4', '#23786d', '#a8591a', '#a8452e', '#7348a8', '#2b6ea6']

export function avatarColor(name: string): string {
  const sum = Array.from(name).reduce((total, char) => total + char.charCodeAt(0), 0)
  return avatarPalette[sum % avatarPalette.length]
}

function Attachment({ card, mode }: { card: EmailCard; mode: RichMode }) {
  const { attachment } = card
  if (!attachment) return null
  const tone = mode.kind === 'revealed' && attachment.clue !== undefined ? mode.toneOf(attachment.clue) : null
  const zone = mode.kind === 'spot' ? attachment.zone : undefined
  const on = zone !== undefined && mode.kind === 'spot' && mode.selected.includes(zone)
  const look = [
    'lr-attach',
    tone ? `lr-attach-${tone}` : '',
    on ? 'lr-attach-on' : '',
    zone ? 'lr-attach-zone' : '',
  ]
    .filter(Boolean)
    .join(' ')
  const inner = (
    <>
      <Paperclip aria-hidden="true" className="lr-attach-icon" />
      <span className="e-visually-hidden">{messages.lesson.card.attachment}: </span>
      <span className="lr-attach-name">{attachment.text}</span>
      {tone && attachment.clue !== undefined ? <Pin n={attachment.clue} tone={tone} /> : null}
    </>
  )
  if (zone && mode.kind === 'spot') {
    return (
      <button type="button" className={look} aria-pressed={on} onClick={() => mode.onToggle(zone)}>
        {inner}
      </button>
    )
  }
  return <div className={look}>{inner}</div>
}

function EmailCardView({ card, mode }: { card: EmailCard; mode: RichMode }) {
  return (
    <article className="lr-msgcard">
      <header className="lr-mail-head">
        <span
          className="lr-mail-avatar"
          style={{ background: card.avatarColor ?? avatarColor(card.fromName) }}
          aria-hidden="true"
        >
          {card.fromName.charAt(0).toUpperCase()}
        </span>
        <div className="lr-mail-who">
          <p className="lr-mail-name">{card.fromName}</p>
          <p className="lr-mail-address">
            <RichText value={card.fromAddress} mode={mode} />
          </p>
        </div>
        <span className="lr-mail-time">{card.time}</span>
      </header>
      <div className="lr-mail-body">
        <p className="lr-mail-subject">
          <RichText value={card.subject} mode={mode} />
        </p>
        {withKeys(card.body, plainText).map(({ key, item }) => (
          <p key={key} className="lr-mail-text">
            <RichText value={item} mode={mode} />
          </p>
        ))}
        <Attachment card={card} mode={mode} />
        {card.button ? (
          <>
            <span className="lr-mail-button">{card.button.label}</span>
            <p className="lr-mail-link">
              <LinkSimple aria-hidden="true" className="lr-mail-link-icon" />
              <span className="e-visually-hidden">{messages.lesson.card.link}: </span>
              <span className="lr-mail-url">
                <RichText value={card.button.url} mode={mode} />
              </span>
            </p>
          </>
        ) : null}
      </div>
    </article>
  )
}

function ChatCardView({ card, mode }: { card: ChatCard; mode: RichMode }) {
  const sms = card.channel === 'sms'
  const Icon = sms ? ChatText : User
  return (
    <article className="lr-msgcard">
      <header className="lr-chat-head">
        <span className="lr-chat-avatar" aria-hidden="true">
          <Icon />
        </span>
        <div className="lr-mail-who">
          <p className="lr-mail-name">
            <RichText value={card.contactName} mode={mode} />
          </p>
          <p className="lr-mail-address">
            {card.contactDetail ? (
              <RichText value={card.contactDetail} mode={mode} />
            ) : sms ? (
              messages.lesson.card.sms
            ) : (
              messages.lesson.card.whatsapp
            )}
          </p>
        </div>
      </header>
      <div className="lr-chat-body">
        {card.notice ? (
          <p className="lr-chat-notice">
            <RichText value={card.notice} mode={mode} />
          </p>
        ) : null}
        {withKeys(card.messages, (message) => plainText(message.text)).map(({ key, item: message }) => (
          <p key={key} className={message.from === 'me' ? 'lr-chat-bubble lr-chat-mine' : 'lr-chat-bubble'}>
            <RichText value={message.text} mode={mode} />
            {message.time ? <span className="lr-chat-time">{message.time}</span> : null}
          </p>
        ))}
      </div>
    </article>
  )
}

function CallCardView({ card, mode }: { card: CallCard; mode: RichMode }) {
  return (
    <article className="lr-msgcard">
      <header className="lr-chat-head">
        <span className="lr-call-avatar" aria-hidden="true">
          <Phone weight="fill" />
        </span>
        <div className="lr-mail-who">
          <p className="lr-mail-name">
            <span className="e-visually-hidden">{messages.lesson.card.call}: </span>
            <RichText value={card.callerName} mode={mode} />
          </p>
          <p className="lr-mail-address">
            <RichText value={card.callerNumber} mode={mode} />
          </p>
        </div>
      </header>
      <div className="lr-call-body">
        <p className="lr-call-said">{messages.lesson.card.said}</p>
        {withKeys(card.lines, plainText).map(({ key, item }) => (
          <p key={key} className="lr-call-line">
            <RichText value={item} mode={mode} />
          </p>
        ))}
      </div>
    </article>
  )
}

export function CardView({ card, mode }: { card: Card; mode: RichMode }) {
  if (card.channel === 'email') return <EmailCardView card={card} mode={mode} />
  if (card.channel === 'call') return <CallCardView card={card} mode={mode} />
  return <ChatCardView card={card} mode={mode} />
}
