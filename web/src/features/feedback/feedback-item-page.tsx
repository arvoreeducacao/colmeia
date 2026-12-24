import { CaretRight, ChatCircleText, WarningCircle } from '@phosphor-icons/react'
import { useEffect, useId, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { announceChange, useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Textarea } from '../../ui/input.js'
import { useListSearch } from '../../ui/list-link.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Choice, decide, type Edit, type FeedbackItem, loadMine, type Sbi } from './api.js'
import { problemText } from './feedback-page.js'
import { feedbackMessages } from './messages.js'
import {
  capitalized,
  excerpt,
  findItem,
  firstName,
  readByText,
  readersOf,
  type Tab,
  tabIds,
  whenText,
} from './view.js'

const t = feedbackMessages.item
const parts = ['situation', 'behavior', 'impact'] as const

function Crumb({ title }: { title?: string }) {
  const search = useListSearch()
  useEffect(() => {
    document.title = pageTitle(title ?? feedbackMessages.title)
  }, [title])
  return (
    <header className="e-top">
      <nav aria-label={feedbackMessages.title} className="fb-crumb">
        <Link to={`/me/feedback${search}`}>{feedbackMessages.title}</Link>
        {title ? (
          <>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{title}</span>
          </>
        ) : null}
      </nav>
    </header>
  )
}

function Origin({ item }: { item: FeedbackItem }) {
  return (
    <p className="fb-origin">
      {capitalized(whenText(item))}
      {item.topic ? `, ${interpolate(feedbackMessages.open.about, { topic: item.topic })}` : ''}
      {item.conversationId ? (
        <>
          {'. '}
          <Link to={`/me/conversations/${item.conversationId}`}>{t.conversation}</Link>
        </>
      ) : null}
    </p>
  )
}

export function editOf(item: FeedbackItem, text: string, sbi: Sbi | null): Edit | undefined {
  if (item.sbi)
    return sbi && parts.some((part) => sbi[part].trim() !== item.sbi?.[part]) ? { sbi } : undefined
  return text.trim() === item.text ? undefined : { text: text.trim() }
}

export function ReviewItem({
  item,
  onDecide,
}: {
  item: FeedbackItem
  onDecide: (choice: Choice, edit?: Edit) => Promise<void>
}) {
  const id = useId()
  const [text, setText] = useState(item.text ?? '')
  const [sbi, setSbi] = useState(item.sbi)
  const [busy, setBusy] = useState<Choice | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const complete = sbi ? parts.every((part) => sbi[part].trim()) : text.trim().length > 0
  const run = async (choice: Choice) => {
    if (busy) return
    setBusy(choice)
    setProblem(null)
    try {
      await onDecide(choice, choice === 'confirm' ? editOf(item, text, sbi) : undefined)
    } catch (error) {
      setProblem(problemText(error))
      setBusy(null)
    }
  }
  return (
    <div className="fb-item">
      <section className="fb-item-main">
        <h1 className="e-model-title">{interpolate(t.yours, { name: firstName(item.receiver.name) })}</h1>
        <Origin item={item} />
        <div className="fb-edit">
          {sbi ? (
            parts.map((part) => (
              <label key={part} className="e-field" htmlFor={`${id}-${part}`}>
                <span className="e-label">{t[part]}</span>
                <Textarea
                  id={`${id}-${part}`}
                  rows={2}
                  maxLength={800}
                  value={sbi[part]}
                  onChange={(event) => setSbi({ ...sbi, [part]: event.target.value })}
                />
              </label>
            ))
          ) : (
            <Textarea
              aria-label={t.text}
              rows={6}
              maxLength={2000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
          <div className="fb-edit-actions">
            <Button
              variant="primary"
              disabled={!complete}
              aria-busy={busy === 'confirm'}
              onClick={() => void run('confirm')}
            >
              {busy === 'confirm' ? t.busy : t.confirm}
            </Button>
            <Button variant="quiet" onClick={() => void run('refuse')}>
              {item.source === 'heard' ? feedbackMessages.waiting.refuse : feedbackMessages.waiting.discard}
            </Button>
          </div>
          {problem ? (
            <p className="fb-problem" role="alert">
              <WarningCircle aria-hidden="true" />
              {problem}
            </p>
          ) : null}
        </div>
      </section>
      <aside className="fb-item-side">
        {item.suggestion && text !== item.suggestion ? (
          <section>
            <h2>{t.clearer}</h2>
            <p className="fb-clearer">{item.suggestion}</p>
            <Button onClick={() => setText(item.suggestion ?? '')}>{t.use}</Button>
          </section>
        ) : null}
        <section>
          <h2>{t.readers}</h2>
          <p>
            {readersOf(item)}
            {item.suggestion ? ` ${t.onlyYou}` : ''}
          </p>
        </section>
      </aside>
    </div>
  )
}

export function ReadItem({ item, tab }: { item: FeedbackItem; tab: Tab }) {
  const shown = tab === 'received' ? item.giver : item.receiver
  const title =
    tab === 'received'
      ? interpolate(t.crumbFrom, { name: item.giver.name })
      : tab === 'given'
        ? interpolate(t.crumbTo, { name: item.receiver.name })
        : interpolate(t.pair, { giver: item.giver.name, receiver: item.receiver.name })
  return (
    <article className="fb-read">
      <header>
        <Avatar name={shown.name} personId={shown.id} size="md" />
        <div>
          <h1>{title}</h1>
          <Origin item={item} />
        </div>
      </header>
      {item.sbi ? (
        <dl className="fb-sbi">
          {parts.map((part) => (
            <div key={part}>
              <dt>{t[part]}</dt>
              <dd>{item.sbi?.[part]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="fb-read-text">{excerpt(item)}</p>
      )}
      <footer>{readByText(item, tab)}</footer>
    </article>
  )
}

export function FeedbackItemPage() {
  const { feedbackId = '' } = useParams()
  const [params] = useSearchParams()
  const search = useListSearch()
  const navigate = useNavigate()
  const resource = useResource(loadMine)
  const wanted = tabIds.find((tab) => tab === params.get('in'))
  const found = resource.status === 'ready' ? findItem(resource.data, feedbackId, wanted) : null
  const title = !found
    ? undefined
    : found.role === 'received'
      ? interpolate(t.crumbFrom, { name: found.item.giver.name })
      : interpolate(t.crumbTo, { name: found.item.receiver.name })
  return (
    <>
      <Crumb title={title} />
      <div className="e-body fb-item-body">
        <ResourceView
          resource={resource}
          loading={feedbackMessages.loading}
          shape="detail"
          heading
          rows={1}
          error={feedbackMessages.failure}
        >
          {() =>
            !found ? (
              <EmptyState
                icon={ChatCircleText}
                title={t.missingTitle}
                text={t.missingText}
                action={<ButtonLink to="/me/feedback">{t.back}</ButtonLink>}
              />
            ) : found.role === 'waiting' ? (
              <ReviewItem
                key={found.item.id}
                item={found.item}
                onDecide={async (choice, edit) => {
                  await decide(found.item, choice, edit)
                  announceChange()
                  navigate(`/me/feedback${search}`)
                }}
              />
            ) : (
              <ReadItem item={found.item} tab={found.role} />
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
