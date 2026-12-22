import { ArrowUpRight, Lifebuoy, X } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import type { Framing, LessonView, Question, Rich } from './api.js'
import { assistantMessages } from './assistant-messages.js'
import { followUps } from './feedback.js'
import { messages } from './messages.js'
import { plainText, RichText, withKeys } from './rich-text.js'

type Bubble = { from: 'you' | 'helper'; text: Rich }

export function hintThread(question: Question): Bubble[] {
  return [
    { from: 'you', text: question.hint.ask },
    ...question.hint.reply.map((text): Bubble => ({ from: 'helper', text })),
  ]
}

export function HintPanel({
  question,
  framing,
  contacts,
  assistantTo = null,
  initialOpen = false,
}: {
  question: Question
  framing: Framing
  contacts: LessonView['contacts']
  assistantTo?: string | null
  initialOpen?: boolean
}) {
  const [open, setOpen] = useState(initialOpen)
  const [asked, setAsked] = useState<string[]>([])
  const panelId = useId()
  const titleId = useId()
  const more = followUps(framing, contacts)
  const thread = [
    ...hintThread(question),
    ...asked.flatMap((ask): Bubble[] => {
      const item = more.find((entry) => entry.ask === ask)
      return item
        ? [
            { from: 'you', text: item.ask },
            { from: 'helper', text: item.reply },
          ]
        : []
    }),
  ]
  const remaining = more.filter((item) => !asked.includes(item.ask))
  return (
    <div className="lr-hint">
      <button
        type="button"
        className={open ? 'lr-hint-toggle lr-hint-toggle-open' : 'lr-hint-toggle'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <X aria-hidden="true" /> : <Lifebuoy aria-hidden="true" />}
        {open ? messages.lesson.hint.close : messages.lesson.hint.open}
      </button>
      {open ? (
        <section id={panelId} className="lr-hint-panel" aria-labelledby={titleId}>
          <h2 id={titleId} className="lr-hint-title">
            <Lifebuoy aria-hidden="true" />
            {messages.lesson.hint.title}
          </h2>
          <ol className="lr-hint-thread" aria-live="polite">
            {withKeys(thread, (bubble) => `${bubble.from}:${plainText(bubble.text)}`).map(
              ({ key, item: bubble }) => (
                <li
                  key={key}
                  className={bubble.from === 'you' ? 'lr-hint-bubble lr-hint-you' : 'lr-hint-bubble'}
                >
                  <span className="e-visually-hidden">
                    {bubble.from === 'you' ? messages.lesson.hint.you : messages.lesson.hint.helper}:{' '}
                  </span>
                  <RichText value={bubble.text} mode={{ kind: 'hint' }} />
                </li>
              ),
            )}
          </ol>
          {remaining.length > 0 ? (
            <fieldset className="lr-hint-more">
              <legend className="e-visually-hidden">{messages.lesson.hint.more}</legend>
              {remaining.map((item) => (
                <Button
                  key={item.ask}
                  size="sm"
                  onClick={() => setAsked((current) => [...current, item.ask])}
                >
                  {item.ask}
                </Button>
              ))}
            </fieldset>
          ) : null}
          {assistantTo ? (
            <a className="lr-hint-other" href={assistantTo} target="_blank" rel="noreferrer">
              {assistantMessages.fromLesson}
              <ArrowUpRight aria-hidden="true" />
              <span className="e-visually-hidden">{assistantMessages.newTab}</span>
            </a>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
