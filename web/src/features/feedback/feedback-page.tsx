import { ChatCircleText, PaperPlaneTilt, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useId, useMemo, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Input } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { askFeedback, loadMine, type Mine, offerFeedback, type Sbi, shareFeedback } from './api.js'
import { feedbackMessages as t } from './messages.js'

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))

type Mode = 'ask' | 'offer'

function StartForm({ mode, data, onSaved }: { mode: Mode; data: Mine; onSaved: (mine: Mine) => void }) {
  const id = useId()
  const copy = t.start[mode]
  const [personId, setPersonId] = useState<string | null>(null)
  const [topic, setTopic] = useState('')
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'failed' } | { kind: 'done'; name: string }>({
    kind: 'idle',
  })
  const options = useMemo(
    () => data.people.map((person) => ({ value: person.id, label: person.name })),
    [data.people],
  )
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) return
    const name = data.people.find((person) => person.id === personId)?.name ?? ''
    setState({ kind: 'busy' })
    try {
      onSaved(
        mode === 'ask'
          ? await askFeedback(personId, topic.trim())
          : await offerFeedback(personId, topic.trim()),
      )
      setPersonId(null)
      setTopic('')
      setState({ kind: 'done', name: name.split(' ')[0] ?? name })
    } catch {
      setState({ kind: 'failed' })
    }
  }
  return (
    <form className="fb-start" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <h3 id={`${id}-title`} className="fb-start-title">
        {copy.title}
      </h3>
      <Select
        label={copy.person}
        placeholder={copy.placeholder}
        options={options}
        value={personId}
        searchable
        disabled={!data.enabled}
        onChange={setPersonId}
      />
      <label className="e-field" htmlFor={`${id}-topic`}>
        <span className="e-label">{t.start.topic}</span>
        <Input
          id={`${id}-topic`}
          value={topic}
          maxLength={200}
          disabled={!data.enabled}
          aria-describedby={`${id}-topic-hint`}
          onChange={(event) => setTopic(event.target.value)}
        />
        <small id={`${id}-topic-hint`} className="fb-hint">
          {t.start.topicHint}
        </small>
      </label>
      <Button type="submit" variant="primary" disabled={!data.enabled || !personId || state.kind === 'busy'}>
        <PaperPlaneTilt aria-hidden="true" />
        {state.kind === 'busy' ? copy.busy : copy.submit}
      </Button>
      {state.kind === 'done' ? (
        <p className="fb-done" role="status">
          {interpolate(copy.done, { name: state.name })}
        </p>
      ) : null}
      {state.kind === 'failed' ? (
        <p className="fb-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {t.start.failed}
        </p>
      ) : null}
    </form>
  )
}

function SbiBlock({ sbi }: { sbi: Sbi }) {
  return (
    <dl className="fb-sbi">
      <dt>{t.received.situation}</dt>
      <dd>{sbi.situation}</dd>
      <dt>{t.received.behavior}</dt>
      <dd>{sbi.behavior}</dd>
      <dt>{t.received.impact}</dt>
      <dd>{sbi.impact}</dd>
    </dl>
  )
}

function ReceivedCard({ item, onSaved }: { item: Mine['received'][number]; onSaved: (mine: Mine) => void }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const share = async (shared: boolean) => {
    setState('busy')
    try {
      onSaved(await shareFeedback(item.id, shared))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="e-card fb-card">
      <header className="fb-card-head">
        <Avatar name={item.giver.name} size="sm" />
        <span className="fb-card-who">
          <b>{interpolate(t.received.from, { name: item.giver.name })}</b>
          {item.topic ? <span>{interpolate(t.received.about, { topic: item.topic })}</span> : null}
        </span>
        {item.deliveredAt ? (
          <span className="fb-card-date e-num">{formatCalendarDate(dayOf(item.deliveredAt), 'long')}</span>
        ) : null}
      </header>
      <SbiBlock sbi={item.sbi} />
      <footer className="fb-card-foot">
        <Checkbox
          checked={item.sharedWithLeader}
          disabled={state === 'busy'}
          onChange={(on) => void share(on)}
        >
          {t.received.share}
        </Checkbox>
        {state === 'failed' ? (
          <p className="fb-problem" role="alert">
            <WarningCircle aria-hidden="true" />
            {t.received.shareFailed}
          </p>
        ) : null}
      </footer>
    </li>
  )
}

export function FeedbackBody({ data, onSaved }: { data: Mine; onSaved: (mine: Mine) => void }) {
  const open = [
    ...data.requested.map((item) => ({
      id: item.id,
      text: interpolate(t.open.askedOf, { name: item.giver.name }),
      topic: item.topic,
      status: item.status,
    })),
    ...data.given
      .filter((item) => item.status !== 'delivered' && item.status !== 'discarded')
      .map((item) => ({
        id: item.id,
        text: interpolate(t.open.givingTo, { name: item.receiver.name }),
        topic: item.topic,
        status: item.status,
      })),
  ]
  return (
    <div className="fb-layout">
      {data.enabled ? null : (
        <div className="fb-off" role="status">
          <WarningCircle aria-hidden="true" />
          <span>
            <b>{t.off.title}</b>
            {t.off.text}
          </span>
        </div>
      )}
      <section className="e-card fb-panel" aria-labelledby="fb-start-title">
        <header className="fb-panel-head">
          <AiMark />
          <div>
            <h2 id="fb-start-title" className="fb-heading">
              {t.start.heading}
            </h2>
            <p className="fb-lead">{t.start.lead}</p>
          </div>
        </header>
        <div className="fb-start-grid">
          <StartForm mode="ask" data={data} onSaved={onSaved} />
          <StartForm mode="offer" data={data} onSaved={onSaved} />
        </div>
      </section>
      {open.length > 0 ? (
        <section aria-labelledby="fb-open-title" className="fb-section">
          <h2 id="fb-open-title" className="fb-heading">
            {t.open.heading}
          </h2>
          <ul className="e-card fb-open">
            {open.map((item) => (
              <li key={item.id}>
                <span>
                  <b>{item.text}</b>
                  {item.topic ? ` ${interpolate(t.received.about, { topic: item.topic })}` : ''}
                </span>
                <span className="fb-open-status">{t.open.status[item.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="fb-received-title" className="fb-section">
        <h2 id="fb-received-title" className="fb-heading">
          {t.received.heading}
        </h2>
        {data.received.length === 0 ? (
          <EmptyState icon={ChatCircleText} title={t.received.heading} text={t.received.empty} look="card" />
        ) : (
          <ul className="fb-list">
            {data.received.map((item) => (
              <ReceivedCard key={item.id} item={item} onSaved={onSaved} />
            ))}
          </ul>
        )}
      </section>
      {data.team.length > 0 ? (
        <section aria-labelledby="fb-team-title" className="fb-section">
          <h2 id="fb-team-title" className="fb-heading">
            {t.team.heading}
          </h2>
          <p className="fb-lead">{t.team.lead}</p>
          <ul className="fb-list">
            {data.team.map((item) => (
              <li key={item.id} className="e-card fb-card">
                <header className="fb-card-head">
                  <Avatar name={item.receiver.name} size="sm" />
                  <span className="fb-card-who">
                    <b>
                      {interpolate(t.team.pair, { giver: item.giver.name, receiver: item.receiver.name })}
                    </b>
                    {item.topic ? <span>{interpolate(t.received.about, { topic: item.topic })}</span> : null}
                  </span>
                </header>
                <SbiBlock sbi={item.sbi} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export function FeedbackPage() {
  const resource = useResource(loadMine)
  const [saved, setSaved] = useState<Mine | null>(null)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body fb-body">
        <ResourceView resource={resource} loading={t.loading} shape="cards" rows={3} error={t.failure}>
          {(data) => <FeedbackBody data={saved ?? data} onSaved={setSaved} />}
        </ResourceView>
      </div>
    </>
  )
}
