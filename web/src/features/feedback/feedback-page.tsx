import { ChatCircleText, WarningCircle } from '@phosphor-icons/react'
import { useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { announceChange, useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, useUrlChoice, useUrlValue } from '../../ui/list-link.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { decide, type FeedbackItem, loadMine, type Mine } from './api.js'
import { feedbackMessages as t } from './messages.js'
import { StartDialog, type StartMode } from './start-dialog.js'
import { capitalized, excerpt, shownItems, type Tab, tabIds, whenText } from './view.js'

export type Outcome = { item: FeedbackItem; choice: 'confirm' | 'refuse' }

export const problemText = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.status === 404)
    ? t.waiting.late
    : t.waiting.failed

function WaitingRow({
  item,
  leads,
  onDecide,
}: {
  item: FeedbackItem
  leads: boolean
  onDecide: (item: FeedbackItem, choice: 'confirm' | 'refuse') => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (choice: 'confirm' | 'refuse') => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await onDecide(item, choice)
    } catch (error) {
      setProblem(problemText(error))
      setBusy(false)
    }
  }
  const name = interpolate(t.waiting.to, { name: item.receiver.name })
  return (
    <li className="fb-waiting-item">
      <Avatar name={item.receiver.name} personId={item.receiver.id} size="sm" />
      <div className="fb-waiting-text">
        <b>{name}</b>
        <small>{capitalized(whenText(item))}</small>
        <p>{excerpt(item)}</p>
        {problem ? (
          <p className="fb-problem" role="alert">
            <WarningCircle aria-hidden="true" />
            {problem}
          </p>
        ) : null}
      </div>
      <div className="fb-waiting-actions">
        <Button variant={leads ? 'primary' : 'default'} aria-busy={busy} onClick={() => void run('confirm')}>
          {t.waiting.confirm}
          <span className="e-visually-hidden"> {name}</span>
        </Button>
        <ListLink className="e-btn e-btn-quiet" to={`/me/feedback/${item.id}`}>
          {t.waiting.adjust}
          <span className="e-visually-hidden"> {name}</span>
        </ListLink>
        <Button variant="quiet" disabled={busy} onClick={() => void run('refuse')}>
          {item.source === 'heard' ? t.waiting.refuse : t.waiting.discard}
          <span className="e-visually-hidden"> {name}</span>
        </Button>
      </div>
    </li>
  )
}

function OutcomeRow({ outcome, onUndo }: { outcome: Outcome; onUndo: () => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null)
  const refused = outcome.choice === 'refuse'
  return (
    <li className="fb-outcome" role="status">
      <span>
        {interpolate(refused ? t.waiting.refused : t.waiting.confirmed, {
          name: outcome.item.receiver.name,
        })}
      </span>
      {refused && !problem ? (
        <Button
          size="sm"
          variant="quiet"
          onClick={() => void onUndo().catch((error: unknown) => setProblem(problemText(error)))}
        >
          {t.waiting.undo}
        </Button>
      ) : null}
      {problem ? <span className="fb-problem">{problem}</span> : null}
    </li>
  )
}

export function WaitingSection({
  waiting,
  outcomes,
  onDecide,
  onUndo,
}: {
  waiting: readonly FeedbackItem[]
  outcomes: readonly Outcome[]
  onDecide: (item: FeedbackItem, choice: 'confirm' | 'refuse') => Promise<void>
  onUndo: (outcome: Outcome) => Promise<void>
}) {
  if (waiting.length === 0 && outcomes.length === 0) return null
  const forms = waiting.every((item) => item.source === 'heard') ? t.waiting.heard : t.waiting.mixed
  return (
    <section className="fb-waiting" aria-label={t.waiting.lead}>
      {waiting.length > 0 ? (
        <>
          <h2 className="fb-waiting-title">{plural(waiting.length, forms)}</h2>
          <p className="fb-waiting-lead">{t.waiting.lead}</p>
        </>
      ) : null}
      <ul className="fb-rows">
        {waiting.map((item, index) => (
          <WaitingRow key={item.id} item={item} leads={index === 0} onDecide={onDecide} />
        ))}
        {outcomes.map((outcome) => (
          <OutcomeRow key={outcome.item.id} outcome={outcome} onUndo={() => onUndo(outcome)} />
        ))}
      </ul>
    </section>
  )
}

export function OpenRequests({ open, viewerId }: { open: Mine['open']; viewerId: string }) {
  if (open.length === 0) return null
  return (
    <section className="fb-open" aria-labelledby="fb-open-title">
      <h2 id="fb-open-title">{t.open.title}</h2>
      <ul>
        {open.map((item) => (
          <li key={item.id}>
            <span>
              {item.giver.id === viewerId
                ? interpolate(t.open.giving, { name: item.receiver.name })
                : interpolate(t.open.asked, { name: item.giver.name })}
              {item.topic ? ` ${interpolate(t.open.about, { topic: item.topic })}` : ''}
            </span>
            <span className="fb-row-when">{t.open.status[item.status]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Row({ item, tab }: { item: FeedbackItem; tab: Tab }) {
  const session = useSession()
  const shown = tab === 'received' ? item.giver : item.receiver
  return (
    <li>
      <ListLink className="fb-row" to={`/me/feedback/${item.id}?in=${tab}`}>
        <Avatar name={shown.name} personId={shown.id} size="sm" />
        <span className="fb-row-who">
          <b>{shown.name}</b>
          {tab === 'team' ? (
            <small>
              {item.giver.id === session.person.id
                ? t.fromYou
                : interpolate(t.from, { name: item.giver.name })}
            </small>
          ) : null}
        </span>
        <span className="fb-row-text">{excerpt(item)}</span>
        <span className="fb-row-when">{whenText(item)}</span>
      </ListLink>
    </li>
  )
}

export function FeedbackBody({ data, onSaved }: { data: Mine; onSaved: (mine: Mine) => void }) {
  const session = useSession()
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [mode, setMode] = useState<StartMode | null>(null)
  const [chosen, setTab] = useUrlChoice('tab', tabIds, 'received')
  const [query, setQuery] = useUrlValue('q')
  const [personId, setPersonId] = useUrlValue('person')
  const tab = chosen === 'team' && !data.leads ? 'received' : chosen
  const filtered = query !== '' || (tab === 'team' && personId !== '')
  const items = shownItems(data[tab], { query, personId: tab === 'team' ? personId : '' })
  const settle = (mine: Mine) => {
    onSaved(mine)
    announceChange()
  }
  const onDecide = async (item: FeedbackItem, choice: 'confirm' | 'refuse') => {
    const mine = await decide(item, choice)
    setOutcomes((current) => [...current.filter((outcome) => outcome.item.id !== item.id), { item, choice }])
    settle(mine)
  }
  const onUndo = async (outcome: Outcome) => {
    const mine = await decide(outcome.item, 'restore')
    setOutcomes((current) => current.filter((item) => item.item.id !== outcome.item.id))
    settle(mine)
  }
  const nothing =
    outcomes.length === 0 &&
    [data.waiting, data.received, data.given, data.team, data.open].every((list) => list.length === 0)
  const team = [
    ...new Map(data.team.map((item) => [item.receiver.id, item.receiver.name] as const)).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  return (
    <>
      <PageHeader
        title={t.title}
        actions={
          data.enabled ? (
            <>
              <Button onClick={() => setMode('ask')}>{t.start.ask.open}</Button>
              <Button onClick={() => setMode('offer')}>{t.start.offer.open}</Button>
            </>
          ) : undefined
        }
      />
      <div className="e-body fb-body">
        {nothing ? (
          <EmptyState
            icon={ChatCircleText}
            title={t.empty.title}
            text={t.empty.text}
            action={
              data.enabled ? (
                <Button variant="primary" onClick={() => setMode('ask')}>
                  {t.start.ask.open}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="fb-layout">
            <WaitingSection waiting={data.waiting} outcomes={outcomes} onDecide={onDecide} onUndo={onUndo} />
            <OpenRequests open={data.open} viewerId={session.person.id} />
            <section>
              <div className="fb-bar">
                <FilterTabs
                  label={t.tabs.label}
                  tabs={tabIds
                    .filter((id) => id !== 'team' || data.leads)
                    .map((id) => ({ id, label: t.tabs[id], count: data[id].length }))}
                  value={tab}
                  onChange={setTab}
                />
                <div className="fb-bar-find">
                  {tab === 'team' && team.length > 1 ? (
                    <Select
                      label={t.person}
                      hideLabel
                      size="sm"
                      options={[
                        { value: 'all', label: t.everyone },
                        ...team.map(([value, label]) => ({ value, label })),
                      ]}
                      value={personId || 'all'}
                      onChange={(value) => setPersonId(value === 'all' ? '' : String(value))}
                    />
                  ) : null}
                  <SearchField label={t.search} value={query} onChange={setQuery} />
                </div>
              </div>
              {items.length === 0 ? (
                <ListEmpty
                  title={filtered ? t.empty.search : t.empty[tab]}
                  onClear={
                    filtered
                      ? () => {
                          setQuery('')
                          setPersonId('')
                        }
                      : undefined
                  }
                />
              ) : (
                <ul className="fb-rows fb-list">
                  {items.map((item) => (
                    <Row key={item.id} item={item} tab={tab} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
      <StartDialog
        mode={mode}
        people={data.people}
        onClose={() => setMode(null)}
        onSaved={(mine) => {
          setMode(null)
          settle(mine)
        }}
      />
    </>
  )
}

export function FeedbackPage() {
  const resource = useResource(loadMine)
  const [saved, setSaved] = useState<Mine | null>(null)
  if (resource.status === 'ready') return <FeedbackBody data={saved ?? resource.data} onSaved={setSaved} />
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body fb-body">
        <ResourceView resource={resource} loading={t.loading} shape="rows" avatar rows={4} error={t.failure}>
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
