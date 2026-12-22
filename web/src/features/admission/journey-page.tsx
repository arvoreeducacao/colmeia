import { Handshake } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Textarea } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadOwnLinks, type OwnLinks } from '../quick-links/api.js'
import { linksIn, OwnLinksGroup } from '../quick-links/own-links.js'
import { useReloadable } from '../time/use-reloadable.js'
import { answerCheckin, type JourneyView, loadJourney } from './api.js'
import { messages } from './messages.js'

const text = messages.journey
const scale = ['1', '2', '3', '4', '5'] as const

type Checkin = JourneyView['checkins'][number]
type Question = JourneyView['questions'][number]

export function completeValues(questions: Question[], values: Record<string, number>): boolean {
  return questions.filter((question) => question.kind === 'scale').every((question) => question.key in values)
}

function CheckinForm({
  checkin,
  questions,
  onSent,
  fetcher = fetch,
}: {
  checkin: Checkin
  questions: Question[]
  onSent: () => void
  fetcher?: typeof fetch
}) {
  const [values, setValues] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'missing' | 'failed'>('idle')
  const titleId = `jr-${checkin.key}`
  const openId = useId()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!completeValues(questions, values)) {
      setState('missing')
      return
    }
    setState('sending')
    try {
      await answerCheckin(checkin.requestId, checkin.key, { values, text: note.trim() || null }, fetcher)
      onSent()
    } catch {
      setState('failed')
    }
  }

  return (
    <form className="e-card jr-checkin" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <h2 className="jr-h" id={titleId}>
        {checkin.name}
      </h2>
      <p className="e-muted jr-lead">{text.checkin.lead}</p>
      {questions.map((question) =>
        question.kind === 'scale' ? (
          <RadioGroup
            key={question.key}
            label={question.text}
            hint={text.checkin.scale}
            look="pill"
            className="jr-scale"
            name={`${checkin.key}-${question.key}`}
            value={values[question.key] === undefined ? null : String(values[question.key])}
            onChange={(value) => setValues((current) => ({ ...current, [question.key]: Number(value) }))}
            options={scale.map((value) => ({ value, label: value }))}
          />
        ) : (
          <div key={question.key} className="jr-open">
            <label className="jr-open-label" htmlFor={openId}>
              {question.text}
            </label>
            <span className="e-muted jr-open-hint" id={`${openId}-hint`}>
              {text.checkin.open}
            </span>
            <Textarea
              id={openId}
              aria-describedby={`${openId}-hint`}
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        ),
      )}
      <div className="jr-actions">
        <Button type="submit" variant="primary" disabled={state === 'sending'}>
          {state === 'sending' ? text.checkin.sending : text.checkin.send}
        </Button>
        {state === 'missing' || state === 'failed' ? (
          <p className="e-field-error" role="alert">
            {state === 'missing' ? text.checkin.missing : text.checkin.failed}
          </p>
        ) : null}
      </div>
    </form>
  )
}

export function JourneyScreen({
  journey,
  links = null,
  onChanged,
  sent = false,
  fetcher,
}: {
  journey: JourneyView
  links?: OwnLinks | null
  onChanged: () => void
  sent?: boolean
  fetcher?: typeof fetch
}) {
  const hasLinks = linksIn(links, 'journey').length > 0
  if (journey.checkins.length === 0 && journey.messages.length === 0 && !hasLinks) {
    return <EmptyState icon={Handshake} title={text.empty.title} text={text.empty.text} />
  }
  return (
    <div className="jr">
      {sent ? (
        <p className="jr-sent" role="status">
          {text.checkin.sent}
        </p>
      ) : null}
      {journey.checkins.map((checkin) => (
        <CheckinForm
          key={`${checkin.requestId}-${checkin.key}`}
          checkin={checkin}
          questions={journey.questions}
          onSent={onChanged}
          fetcher={fetcher}
        />
      ))}
      <OwnLinksGroup own={links} place="journey" />
      {journey.messages.length > 0 ? (
        <section aria-labelledby="jr-messages" className="jr-messages">
          <h2 className="jr-h" id="jr-messages">
            {text.messagesTitle}
          </h2>
          <ol className="jr-list">
            {[...journey.messages].reverse().map((message) => (
              <li key={message.key} className="e-card jr-message">
                <div className="jr-message-head">
                  <b>{message.name}</b>
                  <span className="e-muted e-num">
                    {text.sentOn.replace('{date}', formatCalendarDate(message.sentAt.slice(0, 10)))}
                  </span>
                </div>
                <p className="jr-message-text">{message.text}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  )
}

export function JourneyPage() {
  const { resource, reload } = useReloadable(() => loadJourney)
  const links = useResource(loadOwnLinks)
  const [sent, setSent] = useState(false)
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <ResourceView resource={resource} loading={text.loading} shape="list" error={text.failure}>
          {(journey) => (
            <JourneyScreen
              journey={journey}
              links={links.status === 'ready' ? links.data : null}
              sent={sent}
              onChanged={() => {
                setSent(true)
                reload()
              }}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
