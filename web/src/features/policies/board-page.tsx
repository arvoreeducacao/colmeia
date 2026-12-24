import { Scroll } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { AiBuilding, type AiBuildingSection } from '../../ui/ai-building.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type Board,
  loadPolicyBoard,
  moveNotice,
  moveSuggestion,
  type Notice,
  type NoticeMove,
  type PolicySummary,
  type Suggestion,
  type SuggestionMove,
} from './api.js'
import { policiesMessages as t } from './messages.js'
import { audienceLabel, noticeDoneLine, noticeWhy, stateLabel, suggestionTitle } from './view.js'

export const LEAVE_MS = 300
export const UNDO_MS = 5000

const policySectionBlueprint: readonly AiBuildingSection[] = [
  {
    key: 'section',
    blocks: [
      { kind: 'heading', width: 38 },
      { kind: 'text', lines: 4 },
    ],
  },
]

type Phase = 'shown' | 'working' | 'leaving' | 'undo' | 'gone'

export type Item =
  | { kind: 'notice'; id: string; notice: Notice; phase: Phase; fresh: boolean }
  | {
      kind: 'suggestion'
      id: string
      suggestion: Suggestion
      phase: Phase
      fresh: boolean
      drafted: PolicySummary | null
    }

export function initialItems(board: Board): Item[] {
  return [
    ...board.notices.map(
      (notice): Item => ({
        kind: 'notice',
        id: `notice:${notice.id}`,
        notice,
        phase: 'shown',
        fresh: false,
      }),
    ),
    ...board.suggestions.map(
      (suggestion): Item => ({
        kind: 'suggestion',
        id: `topic:${suggestion.topic}`,
        suggestion,
        phase: 'shown',
        fresh: false,
        drafted: null,
      }),
    ),
  ]
}

const open = (item: Item) =>
  (item.phase === 'shown' || item.phase === 'working') &&
  (item.kind === 'notice' ? item.notice.status === 'proposed' : item.drafted === null)

export const pendingItems = (items: readonly Item[]) => items.filter(open).length

export const primaryItem = (items: readonly Item[]) => items.find(open)?.id ?? null

function NoticeMessage({
  notice,
  value,
  onChange,
}: {
  notice: Notice
  value: string
  onChange: (v: string) => void
}) {
  const ref = useAutoGrow(value)
  const edited = value !== notice.message
  return (
    <div className={edited ? 'po-message-wrap e-ai-draft is-owned' : 'po-message-wrap e-ai-draft'}>
      <textarea
        ref={ref}
        className="po-message e-ai-wash"
        aria-label={interpolate(t.notice.messageLabel, { policy: notice.title })}
        value={value}
        rows={3}
        onChange={(event) => onChange(event.target.value)}
      />
      {edited ? null : <span className="po-ai-caption">{t.editor.aiCaption}</span>}
      <span className="po-link-line">{t.notice.linkLine}</span>
    </div>
  )
}

function NoticeRow({
  item,
  primary,
  busy,
  error,
  onMove,
}: {
  item: Extract<Item, { kind: 'notice' }>
  primary: boolean
  busy: boolean
  error: boolean
  onMove: (move: NoticeMove, message?: string) => void
}) {
  const { notice } = item
  const [shown, setShown] = useState(false)
  const [text, setText] = useState(notice.message)
  const [blank, setBlank] = useState(false)
  if (notice.status === 'sent')
    return (
      <li className={`po-item is-quiet${item.fresh ? ' e-fresh' : ''}`}>
        <p className="po-line" role="status">
          {noticeDoneLine(notice)}
        </p>
      </li>
    )
  const edited = text !== notice.message
  return (
    <li className={`po-item${item.phase === 'leaving' ? ' is-leaving' : ''}`}>
      <StatusDot status="warn" />
      <div className="po-item-body">
        <b>{interpolate(t.notice.title, { policy: notice.title })}</b>
        <p>{noticeWhy(notice)}</p>
        <button
          type="button"
          className="po-text-link"
          aria-expanded={shown}
          onClick={() => setShown((v) => !v)}
        >
          {shown ? t.notice.hideMessage : t.notice.showMessage}
        </button>
        {shown ? (
          <NoticeMessage
            notice={notice}
            value={text}
            onChange={(value) => {
              setText(value)
              setBlank(false)
            }}
          />
        ) : null}
        {blank ? (
          <p className="e-field-error" role="alert">
            {t.notice.empty}
          </p>
        ) : null}
        {error ? (
          <p className="e-field-error" role="alert">
            {t.note.failure}
          </p>
        ) : null}
      </div>
      <div className="po-item-actions">
        <Button
          variant={primary ? 'primary' : 'default'}
          size="sm"
          aria-busy={busy}
          onClick={() => {
            if (busy) return
            if (text.trim() === '') {
              setShown(true)
              return setBlank(true)
            }
            setBlank(false)
            onMove('approve', edited ? text : undefined)
          }}
        >
          {busy ? t.notice.sending : t.notice.approve}
        </Button>
        {busy ? null : (
          <Button variant="quiet" size="sm" onClick={() => onMove('dismiss')}>
            {t.notice.dismiss}
          </Button>
        )}
      </div>
    </li>
  )
}

function SuggestionRow({
  item,
  primary,
  busy,
  error,
  onMove,
}: {
  item: Extract<Item, { kind: 'suggestion' }>
  primary: boolean
  busy: boolean
  error: boolean
  onMove: (move: SuggestionMove) => void
}) {
  const { suggestion, drafted } = item
  if (drafted)
    return (
      <li className={`po-item is-quiet${item.fresh ? ' e-fresh' : ''}`}>
        <p className="po-line" role="status">
          {interpolate(t.note.drafted, { policy: drafted.title })}
          <Link className="po-text-link" to={`/policies/${drafted.id}`}>
            {t.note.openDraft}
          </Link>
        </p>
      </li>
    )
  const working = item.phase === 'working'
  return (
    <li className={`po-item${item.phase === 'leaving' ? ' is-leaving' : ''}`}>
      <StatusDot status="warn" />
      <div className="po-item-body">
        <b>{suggestionTitle(suggestion)}</b>
        {suggestion.kind === 'repeated' ? <p>{t.note.repeatedWhy}</p> : null}
        <ul className="po-examples" aria-label={t.note.examples}>
          {suggestion.examples.map((example) => (
            <li key={example}>{example}</li>
          ))}
        </ul>
        <p className="po-rewritten">{t.note.rewritten}</p>
        {working ? (
          <AiBuilding
            label={suggestion.kind === 'repeated' ? t.note.buildingClearer : t.note.building}
            sections={policySectionBlueprint}
          />
        ) : (
          <p className="po-ai-line">
            <AiMark />
            {suggestion.kind === 'repeated' ? t.note.clarifyWith : t.note.draftWith}
          </p>
        )}
        {error ? (
          <p className="e-field-error" role="alert">
            {t.note.failure}
          </p>
        ) : null}
      </div>
      {working || busy ? null : (
        <div className="po-item-actions">
          <Button variant={primary ? 'primary' : 'default'} size="sm" onClick={() => onMove('draft')}>
            {t.note.draft}
          </Button>
          <Button variant="quiet" size="sm" onClick={() => onMove('dismiss')}>
            {t.note.dismiss}
          </Button>
        </div>
      )}
    </li>
  )
}

export function DoubtsNote({ board }: { board: Board }) {
  const [items, setItems] = useState(() => initialItems(board))
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
    }
  }, [])
  const patch = (id: string, change: Partial<Item>) =>
    setItems((current) => current.map((item) => (item.id === id ? ({ ...item, ...change } as Item) : item)))
  const later = (id: string, ms: number, run: () => void) => {
    const previous = timers.current.get(id)
    if (previous) clearTimeout(previous)
    timers.current.set(id, setTimeout(run, ms))
  }
  const leave = (id: string) => {
    patch(id, { phase: 'leaving' })
    later(id, LEAVE_MS, () => {
      patch(id, { phase: 'undo' })
      later(id, UNDO_MS, () => patch(id, { phase: 'gone' }))
    })
  }
  const run = async (item: Item, action: () => Promise<void>) => {
    setBusy(item.id)
    setFailed(null)
    try {
      await action()
    } catch {
      patch(item.id, { phase: 'shown' })
      setFailed(item.id)
    } finally {
      setBusy(null)
    }
  }
  const onNotice = (item: Extract<Item, { kind: 'notice' }>, move: NoticeMove, message?: string) =>
    run(item, async () => {
      const notice = await moveNotice(item.notice.id, move, message)
      if (move === 'dismiss') return leave(item.id)
      const timer = timers.current.get(item.id)
      if (timer) clearTimeout(timer)
      patch(item.id, { notice, phase: 'shown', fresh: move === 'approve' })
    })
  const onSuggestion = (item: Extract<Item, { kind: 'suggestion' }>, move: SuggestionMove) =>
    run(item, async () => {
      if (move === 'draft') patch(item.id, { phase: 'working' })
      const result = await moveSuggestion(item.suggestion.topic, move)
      if (move === 'dismiss') return leave(item.id)
      const timer = timers.current.get(item.id)
      if (timer) clearTimeout(timer)
      patch(item.id, {
        phase: 'shown',
        fresh: move === 'draft',
        drafted: move === 'draft' && 'id' in result ? result : null,
      })
    })
  const undo = (item: Item) =>
    item.kind === 'notice' ? void onNotice(item, 'undo') : void onSuggestion(item, 'undo')
  const primary = primaryItem(items)
  const visible = items.filter((item) => item.phase !== 'gone')
  return (
    <section className="po-note" aria-labelledby="po-note-title">
      <header className="po-note-head">
        <AiMark />
        <AiTag>{t.note.tag}</AiTag>
      </header>
      <h2 className="po-note-title" id="po-note-title">
        {t.note.title}
      </h2>
      <p className="po-note-text">{t.note.intro}</p>
      {visible.length === 0 ? (
        <p className="po-note-text">{t.note.quiet}</p>
      ) : (
        <>
          <p className="po-note-count" aria-live="polite">
            {plural(pendingItems(items), t.note.pending)}
          </p>
          <ul className="po-items">
            {visible.map((item) => {
              if (item.phase === 'undo')
                return (
                  <li key={item.id} className="po-item is-quiet">
                    <p className="po-line" role="status">
                      {t.note.dismissed}
                      <button
                        type="button"
                        className="po-text-link"
                        onClick={() => {
                          if (busy !== item.id) undo(item)
                        }}
                      >
                        {t.note.undo}
                      </button>
                    </p>
                  </li>
                )
              const shared = {
                primary: item.id === primary,
                busy: busy === item.id,
                error: failed === item.id,
              }
              return item.kind === 'notice' ? (
                <NoticeRow
                  key={item.id}
                  item={item}
                  {...shared}
                  onMove={(move, m) => void onNotice(item, move, m)}
                />
              ) : (
                <SuggestionRow
                  key={item.id}
                  item={item}
                  {...shared}
                  onMove={(move) => void onSuggestion(item, move)}
                />
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

export function PolicyTable({ policies }: { policies: readonly PolicySummary[] }) {
  return (
    <section className="e-card po-card" aria-labelledby="po-table-title">
      <h2 id="po-table-title" className="e-h2 po-h2">
        {t.board.tableLabel}
        <HelpTip label={t.audience.label} text={t.audience.help} />
      </h2>
      <table className="e-tbl po-tbl">
        <thead>
          <tr>
            <th scope="col">{t.board.name}</th>
            <th scope="col" className="po-wide">
              {t.board.audience}
            </th>
            <th scope="col" className="po-wide">
              {t.board.state}
            </th>
          </tr>
        </thead>
        <tbody>
          {policies.map((policy) => (
            <tr key={policy.id}>
              <th scope="row">
                <Link to={`/policies/${policy.id}`}>{policy.title}</Link>
                <span className="po-narrow">
                  {audienceLabel(policy.audience)} · {stateLabel(policy)}
                </span>
                {policy.aiDraft ? (
                  <span className="po-ai-line">
                    <AiMark />
                    {t.board.aiDraft}
                  </span>
                ) : null}
              </th>
              <td className="po-wide">{audienceLabel(policy.audience)}</td>
              <td className="po-wide">
                <span className="po-state">
                  <StatusDot status={policy.published === null ? 'idle' : 'ok'} />
                  {stateLabel(policy)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function BoardView({ board }: { board: Board }) {
  const anyPublished = board.policies.some((policy) => policy.published !== null)
  return (
    <>
      {board.notices.length + board.suggestions.length > 0 || anyPublished ? (
        <DoubtsNote board={board} />
      ) : null}
      {board.policies.length === 0 ? (
        <EmptyState
          icon={Scroll}
          title={t.board.empty.title}
          text={t.board.empty.text}
          action={
            <ButtonLink variant="primary" to="/policies/new">
              {t.board.create}
            </ButtonLink>
          }
        />
      ) : (
        <PolicyTable policies={board.policies} />
      )}
    </>
  )
}

export function PoliciesBoardPage() {
  const load = useCallback((signal: AbortSignal) => loadPolicyBoard(signal), [])
  const resource = useResource(load)
  return (
    <>
      <PageHeader
        title={t.board.title}
        meta={<HelpTip label={t.board.title} text={t.board.help} side="below" />}
        actions={<ButtonLink to="/policies/new">{t.board.create}</ButtonLink>}
      />
      <div className="e-body po-body">
        <ModelHead
          eyebrow={t.board.eyebrow}
          title={t.board.title}
          pending={resource.status === 'loading'}
          summary={
            resource.status === 'ready'
              ? interpolate(t.board.summary.line, {
                  published: plural(
                    resource.data.policies.filter((policy) => policy.published !== null).length,
                    t.board.summary.published,
                  ),
                  total: plural(resource.data.policies.length, t.board.summary.total),
                })
              : undefined
          }
        />
        <ResourceView resource={resource} loading={t.board.loading} shape="table" error={t.board.failure}>
          {(board) => <BoardView board={board} />}
        </ResourceView>
      </div>
    </>
  )
}
