import { ChatCircleText, PaperPlaneTilt, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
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
import { StatusDot } from '../../ui/status-dot.js'
import {
  askFeedback,
  decideFeedback,
  type FeedbackStatus,
  loadMine,
  type Mine,
  offerFeedback,
  type Sbi,
  shareFeedback,
} from './api.js'
import { feedbackMessages as t } from './messages.js'

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))

type Mode = 'ask' | 'offer'

function StartForm({ mode, data, onSaved }: { mode: Mode; data: Mine; onSaved: (mine: Mine) => void }) {
  const id = useId()
  const copy = t.start[mode]
  const [personId, setPersonId] = useState<string | null>(null)
  const [topic, setTopic] = useState('')
  const [state, setState] = useState<
    { kind: 'idle' | 'busy' | 'failed' | 'missing' | 'off' } | { kind: 'done'; name: string }
  >({
    kind: 'idle',
  })
  const options = useMemo(
    () => data.people.map((person) => ({ value: person.id, label: person.name })),
    [data.people],
  )
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!personId) {
      setState({ kind: 'missing' })
      return
    }
    if (!data.enabled) {
      setState({ kind: 'off' })
      return
    }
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
        error={state.kind === 'missing' ? t.start.pickPerson : undefined}
        onChange={(value) => {
          setPersonId(value)
          if (state.kind === 'missing') setState({ kind: 'idle' })
        }}
      />
      <label className="e-field" htmlFor={`${id}-topic`}>
        <span className="e-label">{t.start.topic}</span>
        <Input
          id={`${id}-topic`}
          value={topic}
          maxLength={200}
          aria-describedby={`${id}-topic-hint`}
          onChange={(event) => setTopic(event.target.value)}
        />
        <small id={`${id}-topic-hint`} className="fb-hint">
          {t.start.topicHint}
        </small>
      </label>
      <Button type="submit" variant="primary" aria-busy={state.kind === 'busy'}>
        <PaperPlaneTilt aria-hidden="true" />
        {state.kind === 'busy' ? copy.busy : copy.submit}
      </Button>
      {state.kind === 'done' ? (
        <p className="fb-done" role="status">
          {interpolate(copy.done, { name: state.name })}
        </p>
      ) : null}
      {state.kind === 'failed' || state.kind === 'off' ? (
        <p className="fb-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {state.kind === 'off' ? t.start.off : t.start.failed}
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

export const UNDO_MS = 5000

function ReceivedCard({
  item,
  leader,
  onSaved,
}: {
  item: Mine['received'][number]
  leader: Mine['leader']
  onSaved: (mine: Mine) => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [notice, setNotice] = useState<{ shared: boolean; at: number } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [notice])
  const share = async (shared: boolean, undo = false) => {
    setState('busy')
    try {
      onSaved(await shareFeedback(item.id, shared))
      setState('idle')
      setNotice(undo ? null : { shared, at: Date.now() })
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
          <span className="fb-card-shaped">
            {interpolate(t.received.shaped, { name: item.giver.name.split(' ')[0] ?? item.giver.name })}
          </span>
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
        {notice && leader ? (
          <p key={notice.at} className="fb-share-notice e-fresh" role="status">
            {interpolate(notice.shared ? t.received.sharedOn : t.received.sharedOff, { name: leader.name })}
            <Button size="sm" variant="quiet" onClick={() => void share(!notice.shared, true)}>
              {t.received.undo}
            </Button>
          </p>
        ) : null}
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

type OpenItem = {
  id: string
  text: string
  topic: string | null
  status: FeedbackStatus
  receiver: string | null
  sbi: Sbi | null
}

const dotOf = (status: FeedbackStatus) =>
  status === 'confirming' ? 'warn' : status === 'unreachable' ? 'risk' : 'idle'

function OpenRow({
  item,
  open,
  onToggle,
  onSaved,
}: {
  item: OpenItem
  open: boolean
  onToggle: () => void
  onSaved: (mine: Mine) => void
}) {
  const id = useId()
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const decide = async (choice: 'send' | 'discard') => {
    setState('busy')
    try {
      onSaved(await decideFeedback(item.id, choice))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="fb-open-item">
      <div className="fb-open-row">
        <span className="fb-open-what">
          <b>{item.text}</b>
          {item.topic ? ` ${interpolate(t.received.about, { topic: item.topic })}` : ''}
        </span>
        <span className="fb-open-status">
          <StatusDot status={dotOf(item.status)} />
          {t.open.status[item.status]}
        </span>
        {item.sbi ? (
          <Button
            size="sm"
            variant="quiet"
            className="fb-open-action"
            aria-expanded={open}
            aria-controls={`${id}-text`}
            onClick={onToggle}
          >
            {open ? t.open.hide : t.open.review}
          </Button>
        ) : null}
      </div>
      {item.sbi && open ? (
        <div id={`${id}-text`} className="fb-review">
          <SbiBlock sbi={item.sbi} />
          <div className="fb-review-actions">
            <Button
              size="sm"
              variant="primary"
              aria-busy={state === 'busy'}
              onClick={() => void decide('send')}
            >
              {interpolate(t.open.send, { name: item.receiver ?? '' })}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void decide('discard')}>
              {t.open.discard}
            </Button>
            {state === 'failed' ? (
              <p className="fb-problem" role="alert">
                <WarningCircle aria-hidden="true" />
                {t.open.decideFailed}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  )
}

export function FeedbackBody({
  data,
  onSaved,
  reviewing = null,
}: {
  data: Mine
  onSaved: (mine: Mine) => void
  reviewing?: string | null
}) {
  const [openId, setOpenId] = useState<string | null>(reviewing)
  const open: OpenItem[] = [
    ...data.requested.map((item) => ({
      id: item.id,
      text: interpolate(t.open.askedOf, { name: item.giver.name }),
      topic: item.topic,
      status: item.status,
      receiver: null,
      sbi: null,
    })),
    ...data.given
      .filter((item) => item.status !== 'delivered' && item.status !== 'discarded')
      .map((item) => ({
        id: item.id,
        text: interpolate(t.open.givingTo, { name: item.receiver.name }),
        topic: item.topic,
        status: item.status,
        receiver: item.receiver.name.split(' ')[0] ?? item.receiver.name,
        sbi: item.status === 'confirming' ? item.sbi : null,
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
              <OpenRow
                key={item.id}
                item={item}
                open={openId === item.id}
                onToggle={() => setOpenId((current) => (current === item.id ? null : item.id))}
                onSaved={onSaved}
              />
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
              <ReceivedCard key={item.id} item={item} leader={data.leader} onSaved={onSaved} />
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
  const [params] = useSearchParams()
  const resource = useResource(loadMine)
  const [saved, setSaved] = useState<Mine | null>(null)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body fb-body">
        <ResourceView resource={resource} loading={t.loading} shape="cards" rows={3} error={t.failure}>
          {(data) => (
            <FeedbackBody data={saved ?? data} onSaved={setSaved} reviewing={params.get('review')} />
          )}
        </ResourceView>
      </div>
    </>
  )
}
