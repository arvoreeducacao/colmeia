import { ChatCircleText, PaperPlaneTilt, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, AiTag, prefersReducedMotion } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Input, Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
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
        <Avatar name={item.giver.name} personId={item.giver.id} size="sm" />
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

export const LEAVE_MS = 300

export type Outcome =
  | { id: string; kind: 'delivered'; name: string; at: string }
  | { id: string; kind: 'discarded'; name: string; at: string }

const sbiFields = ['situation', 'behavior', 'impact'] as const

const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso))

function ReviewField({
  field,
  value,
  owned,
  onChange,
}: {
  field: (typeof sbiFields)[number]
  value: string
  owned: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className={owned ? 'fb-review-field e-ai-draft is-owned' : 'fb-review-field e-ai-draft'}>
      <div className="fb-review-label">
        <label htmlFor={id}>{t.received[field]}</label>
        {owned ? null : <AiTag>{t.open.aiWrote}</AiTag>}
      </div>
      <Textarea
        id={id}
        className="fb-review-input e-ai-wash"
        value={value}
        rows={2}
        maxLength={800}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

function OpenRow({
  item,
  open,
  onToggle,
  onDone,
}: {
  item: OpenItem
  open: boolean
  onToggle: () => void
  onDone: (outcome: Outcome, mine: Mine) => void
}) {
  const id = useId()
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'leaving'>('idle')
  const [text, setText] = useState<Sbi | null>(item.sbi)
  const [owned, setOwned] = useState<ReadonlySet<string>>(new Set())
  const edit = (field: (typeof sbiFields)[number], value: string) => {
    setText((current) => (current ? { ...current, [field]: value } : current))
    setOwned((current) => new Set([...current, field]))
  }
  const complete = text !== null && sbiFields.every((field) => text[field].trim().length > 0)
  const decide = async (choice: 'send' | 'discard') => {
    if (choice === 'send' && !complete) return
    setState('busy')
    try {
      const mine = await decideFeedback(
        item.id,
        choice,
        choice === 'send' && owned.size > 0 && text ? text : undefined,
      )
      setState('leaving')
      const outcome: Outcome = {
        id: item.id,
        kind: choice === 'send' ? 'delivered' : 'discarded',
        name: item.receiver ?? '',
        at: new Date().toISOString(),
      }
      setTimeout(() => onDone(outcome, mine), prefersReducedMotion() ? 0 : LEAVE_MS)
    } catch {
      setState('failed')
    }
  }
  return (
    <li className={state === 'leaving' ? 'fb-open-item is-leaving' : 'fb-open-item'}>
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
      {text && open ? (
        <div id={`${id}-text`} className="fb-review">
          {sbiFields.map((field) => (
            <ReviewField
              key={field}
              field={field}
              value={text[field]}
              owned={owned.has(field)}
              onChange={(value) => edit(field, value)}
            />
          ))}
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

function OutcomeRow({
  outcome,
  onUndo,
  onExpire,
}: {
  outcome: Outcome
  onUndo: () => void
  onExpire: () => void
}) {
  const expire = useRef(onExpire)
  expire.current = onExpire
  useEffect(() => {
    if (outcome.kind !== 'discarded') return
    const timer = setTimeout(() => expire.current(), UNDO_MS)
    return () => clearTimeout(timer)
  }, [outcome])
  return (
    <li className="fb-open-item">
      <p className="fb-outcome e-fresh" role="status">
        {outcome.kind === 'delivered'
          ? interpolate(t.open.delivered, { name: outcome.name, time: timeOf(outcome.at) })
          : interpolate(t.open.discarded, { name: outcome.name })}
        {outcome.kind === 'discarded' ? (
          <Button size="sm" variant="quiet" onClick={onUndo}>
            {t.open.undo}
          </Button>
        ) : null}
      </p>
    </li>
  )
}

export function FeedbackBody({
  data,
  onSaved,
  reviewing = null,
  initialOutcomes = [],
}: {
  data: Mine
  onSaved: (mine: Mine) => void
  reviewing?: string | null
  initialOutcomes?: Outcome[]
}) {
  const [openId, setOpenId] = useState<string | null>(reviewing)
  const [outcomes, setOutcomes] = useState<Outcome[]>(initialOutcomes)
  const done = (outcome: Outcome, mine: Mine) => {
    setOutcomes((current) => [...current.filter((item) => item.id !== outcome.id), outcome])
    onSaved(mine)
  }
  const forget = (id: string) => setOutcomes((current) => current.filter((item) => item.id !== id))
  const undo = async (outcome: Outcome) => {
    try {
      onSaved(await decideFeedback(outcome.id, 'restore'))
      forget(outcome.id)
      setOpenId(outcome.id)
    } catch {
      forget(outcome.id)
    }
  }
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
      {open.length > 0 || outcomes.length > 0 ? (
        <section aria-labelledby="fb-open-title" className="fb-section">
          <h2 id="fb-open-title" className="fb-heading">
            {t.open.heading}
          </h2>
          <ul className="e-card fb-open">
            {open
              .filter((item) => !outcomes.some((outcome) => outcome.id === item.id))
              .map((item) => (
                <OpenRow
                  key={item.id}
                  item={item}
                  open={openId === item.id}
                  onToggle={() => setOpenId((current) => (current === item.id ? null : item.id))}
                  onDone={done}
                />
              ))}
            {outcomes.map((outcome) => (
              <OutcomeRow
                key={outcome.id}
                outcome={outcome}
                onUndo={() => void undo(outcome)}
                onExpire={() => forget(outcome.id)}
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
          <EmptyState icon={ChatCircleText} title={t.received.emptyTitle} text={t.received.empty} />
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
                  <Avatar name={item.receiver.name} personId={item.receiver.id} size="sm" />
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
        <ModelHead eyebrow={shellMessages.modes.me} title={t.title} />
        <ResourceView resource={resource} loading={t.loading} shape="cards" rows={3} error={t.failure}>
          {(data) => (
            <FeedbackBody data={saved ?? data} onSaved={setSaved} reviewing={params.get('review')} />
          )}
        </ResourceView>
      </div>
    </>
  )
}
