import {
  ArrowBendUpLeft,
  ChatsCircle,
  ChatText,
  CheckCircle,
  EnvelopeSimple,
  type Icon,
  Lightning,
  ListChecks,
  MagnifyingGlass,
  Phone,
  XCircle,
} from '@phosphor-icons/react'
import { interpolate, plural } from '../../i18n/format.js'
import { Checkbox } from '../../ui/checkbox.js'
import { RadioGroup } from '../../ui/radio-group.js'
import type { Answer, Framing, InboxItem, Question } from './api.js'
import { CardView } from './cards.js'
import { toneOf, wordsFor } from './feedback.js'
import { toggleItem, toggleZone } from './lesson-flow.js'
import { messages } from './messages.js'
import { Pin, plainMode, type RichMode } from './rich-text.js'

type Props = {
  question: Question
  selection: Answer
  onSelect: (selection: Answer) => void
  checked: boolean
  framing: Framing
}

const channelIcons: Record<string, Icon> = {
  email: EnvelopeSimple,
  call: Phone,
  sms: ChatText,
  whatsapp: ChatsCircle,
}

function eyebrow(question: Question, framing: Framing): { icon: Icon; label: string; challenge: boolean } {
  const { eyebrow: labels } = messages.lesson
  switch (question.kind) {
    case 'judge':
      return {
        icon: channelIcons[question.card.channel] ?? EnvelopeSimple,
        label: wordsFor(framing).question,
        challenge: false,
      }
    case 'choice':
      return { icon: ListChecks, label: labels.choice, challenge: false }
    case 'spot':
      return { icon: MagnifyingGlass, label: labels.spot, challenge: false }
    case 'chat':
      return { icon: ChatsCircle, label: labels.chat, challenge: false }
    case 'challenge':
      return { icon: Lightning, label: labels.challenge, challenge: true }
  }
}

export function spotInstruction(picks: number | undefined): string {
  const count = picks ?? 1
  return count > 1 ? interpolate(messages.lesson.spotMany, { count }) : messages.lesson.spotOne
}

function optionLook(question: Question, index: number, selection: Answer, checked: boolean): string {
  const answer = 'answer' in question ? question.answer : undefined
  const picked = selection.option === index
  if (checked && index === answer) return 'lr-option lr-option-right'
  if (checked && picked) return 'lr-option lr-option-wrong'
  if (picked) return 'lr-option lr-option-picked'
  return checked ? 'lr-option' : 'lr-option lr-option-idle'
}

function Options({ question, selection, onSelect, checked }: Omit<Props, 'framing'>) {
  if (question.kind !== 'choice' && question.kind !== 'chat') return null
  const reply = question.kind === 'chat'
  return (
    <RadioGroup
      label={messages.lesson.optionsLabel}
      hideLabel
      look="plain"
      className="lr-options"
      name={question.id}
      disabled={checked}
      value={selection.option === null ? null : String(selection.option)}
      onChange={(value) => onSelect({ ...selection, option: Number(value) })}
      options={question.options.map((option, index) => ({
        value: String(index),
        className: optionLook(question, index, selection, checked),
        label: (
          <>
            {reply ? (
              <ArrowBendUpLeft aria-hidden="true" className="lr-option-mark" />
            ) : (
              <span className="lr-option-key" aria-hidden="true">
                {index + 1}
              </span>
            )}
            <span className="lr-option-text">{option}</span>
            {checked && index === question.answer ? (
              <CheckCircle weight="fill" aria-hidden="true" className="lr-option-right-icon" />
            ) : null}
          </>
        ),
      }))}
    />
  )
}

function itemLook(item: InboxItem, on: boolean, checked: boolean): string {
  const marked = on ? ' lr-inbox-marked' : ''
  if (checked) return `lr-inbox-row ${item.scam ? 'lr-inbox-scam' : 'lr-inbox-safe'}${marked}`
  return on ? `lr-inbox-row lr-inbox-on${marked}` : 'lr-inbox-row'
}

function itemVerdict(item: InboxItem, on: boolean, framing: Framing): string {
  const words = wordsFor(framing)
  if (item.scam) return on ? words.riskyMarked : words.riskyMissed
  return on ? messages.lesson.inbox.safeMarked : messages.lesson.inbox.safe
}

function Inbox({ question, selection, onSelect, checked, framing }: Props) {
  if (question.kind !== 'challenge') return null
  return (
    <fieldset className="lr-inbox">
      <legend className="e-visually-hidden">{messages.lesson.optionsLabel}</legend>
      {question.items.map((item) => {
        const on = selection.items.includes(item.id)
        const ChannelIcon = channelIcons[item.channel] ?? EnvelopeSimple
        const tone = item.scam ? 'danger' : 'safe'
        const VerdictIcon = item.scam ? XCircle : CheckCircle
        return (
          <Checkbox
            key={item.id}
            look="plain"
            className={itemLook(item, on, checked)}
            checked={on}
            disabled={checked}
            onChange={() => onSelect(toggleItem(selection, item.id))}
          >
            <span className="lr-inbox-channel" aria-hidden="true">
              <ChannelIcon />
            </span>
            <span className="lr-inbox-text">
              <span className="lr-inbox-from">
                <span className="e-visually-hidden">{messages.lesson.inbox[item.channel]}: </span>
                {item.from}
              </span>
              {item.detail ? <span className="lr-inbox-detail">{item.detail}</span> : null}
              <span className="lr-inbox-preview">
                {item.subject ? <b>{item.subject}. </b> : null}
                {item.preview}
              </span>
              {checked ? (
                <span className={item.scam ? 'lr-inbox-verdict lr-inbox-verdict-scam' : 'lr-inbox-verdict'}>
                  {item.clue !== undefined ? (
                    <Pin n={item.clue} tone={tone} />
                  ) : (
                    <VerdictIcon weight="fill" aria-hidden="true" />
                  )}
                  {itemVerdict(item, on, framing)}
                </span>
              ) : null}
            </span>
            <span className="lr-inbox-box" aria-hidden="true" />
          </Checkbox>
        )
      })}
    </fieldset>
  )
}

export function markedText(count: number, framing: Framing): string {
  return plural(count, wordsFor(framing).marked)
}

export function QuestionView({ question, selection, onSelect, checked, framing }: Props) {
  const head = eyebrow(question, framing)
  const revealed: RichMode = { kind: 'revealed', toneOf: (clue) => toneOf(question, clue) }
  const shown = checked ? revealed : plainMode
  const HeadIcon = head.icon
  return (
    <div className="lr-question">
      <p className={head.challenge ? 'lr-eyebrow lr-eyebrow-challenge' : 'lr-eyebrow'}>
        <HeadIcon aria-hidden="true" />
        {head.label}
      </p>
      <h1 className="lr-prompt" tabIndex={-1}>
        {question.prompt}
      </h1>
      {question.kind === 'judge' ? <CardView card={question.card} mode={shown} /> : null}
      {question.kind === 'spot' ? (
        <>
          <CardView
            card={question.card}
            mode={
              checked
                ? revealed
                : {
                    kind: 'spot',
                    selected: selection.zones,
                    onToggle: (zone) => onSelect(toggleZone(selection, zone, (question.picks ?? 1) > 1)),
                  }
            }
          />
          {checked ? null : <p className="lr-instruction">{spotInstruction(question.picks)}</p>}
        </>
      ) : null}
      {(question.kind === 'choice' || question.kind === 'chat') && question.card ? (
        <CardView card={question.card} mode={shown} />
      ) : null}
      <Options question={question} selection={selection} onSelect={onSelect} checked={checked} />
      <Inbox
        question={question}
        selection={selection}
        onSelect={onSelect}
        checked={checked}
        framing={framing}
      />
    </div>
  )
}
