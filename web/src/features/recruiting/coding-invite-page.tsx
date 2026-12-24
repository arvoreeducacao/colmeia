import { CheckCircle, UsersThree, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { EmptyState } from '../../ui/empty-state.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { SearchField } from '../../ui/search-field.js'
import type { RecruitingClient } from './api/client.js'
import {
  type Challenge,
  type CodingInvitable,
  type CodingInviteResult,
  type CodingNotice,
  type CodingPlan,
  maxInvites,
  type RecentPlan,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { CodingHeader, CodingNav, codingSessionsPath } from './coding-nav.js'
import {
  PlanFields,
  PlanSummary,
  planRows,
  repeatable,
  suggestedMinutes,
  totalsOf,
  usePlanDraft,
} from './coding-plan-form.js'
import { useWay, WayPicker } from './coding-way.js'
import { messages } from './messages.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.codingInvite
const PREVIEW_DELAY_MS = 400

export type InviteClient = Pick<
  RecruitingClient,
  | 'getPrepKit'
  | 'listChallenges'
  | 'listRecentPlans'
  | 'listCodingInvitable'
  | 'getCodingSetup'
  | 'previewCodingInvite'
  | 'sendCodingInvites'
>

export function PeoplePicker({
  people,
  chosen,
  disabled,
  onChange,
}: {
  people: readonly CodingInvitable[]
  chosen: ReadonlySet<string>
  disabled: boolean
  onChange: (next: ReadonlySet<string>) => void
}) {
  const titleId = useId()
  const [query, setQuery] = useState('')
  const shown = people.filter((person) =>
    matches(`${person.candidateName} ${person.openingTitle} ${person.stageName}`, query),
  )
  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (!next.delete(id)) next.add(id)
    onChange(next)
  }
  return (
    <section className="rc-plan" aria-labelledby={titleId}>
      <header className="rc-plan-head">
        <h2 id={titleId} className="rc-plan-heading">
          {text.who}
        </h2>
        <p className="rc-plan-intro">{text.whoHint}</p>
      </header>
      <SearchField label={text.search} value={query} onChange={setQuery} />
      {shown.length === 0 ? <p className="rc-plan-note">{text.nobody}</p> : null}
      <ul className="rc-invite-people">
        {shown.map((person) => {
          const on = chosen.has(person.applicationId)
          return (
            <li key={person.applicationId}>
              <Checkbox
                checked={on}
                disabled={disabled || (!on && chosen.size >= maxInvites)}
                onChange={() => toggle(person.applicationId)}
              >
                <span className="rc-board-who">
                  <b>{person.candidateName}</b>
                  <small>
                    {person.openingTitle} · {person.waiting ? text.waiting : person.stageName}
                  </small>
                </span>
              </Checkbox>
            </li>
          )
        })}
      </ul>
      <p className="rc-plan-hint" role="status">
        {chosen.size >= maxInvites
          ? interpolate(text.max, { max: maxInvites })
          : plural(chosen.size, text.chosen)}
      </p>
    </section>
  )
}

export function InviteResults({
  results,
  people,
  onAgain,
}: {
  results: readonly CodingInviteResult[]
  people: readonly CodingInvitable[]
  onAgain: () => void
}) {
  const sent = results.filter((result) => result.outcome === 'sent').length
  return (
    <section className="rc-plan" aria-label={text.results}>
      <p className="rc-plan-heading" role="status">
        {plural(sent, text.sent)}
      </p>
      <ul className="rc-invite-results">
        {results.map(({ applicationId, outcome }) => (
          <li key={applicationId}>
            {outcome === 'sent' ? <CheckCircle aria-hidden="true" /> : <WarningCircle aria-hidden="true" />}
            <span className="rc-board-who">
              <b>{people.find((person) => person.applicationId === applicationId)?.candidateName}</b>
              <small>{text.outcomes[outcome]}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="rc-plan-foot">
        <ButtonLink variant="primary" to={codingSessionsPath}>
          {text.seeAll}
        </ButtonLink>
        <Button onClick={onAgain}>{text.again}</Button>
      </div>
    </section>
  )
}

type Preview =
  { status: 'idle' | 'loading' | 'failed' } | { status: 'ready'; notice: CodingNotice; name: string }

function useInvitePreview(
  client: InviteClient,
  person: CodingInvitable | undefined,
  plan: CodingPlan | null,
) {
  const [preview, setPreview] = useState<Preview>({ status: 'idle' })
  const key = person && plan ? JSON.stringify([person.applicationId, person.candidateName, plan]) : null
  useEffect(() => {
    if (!key) {
      setPreview({ status: 'idle' })
      return
    }
    const [applicationId, name, wanted] = JSON.parse(key) as [string, string, CodingPlan]
    let current = true
    setPreview((before) => (before.status === 'ready' ? before : { status: 'loading' }))
    const timer = window.setTimeout(() => {
      client.previewCodingInvite(applicationId, wanted).then(
        (notice) => current && setPreview({ status: 'ready', notice, name }),
        () => current && setPreview({ status: 'failed' }),
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [client, key])
  return preview
}

export function InviteForm({
  client,
  people,
  challenges,
  plans,
  setup,
  first,
  cap,
  onSent,
}: {
  client: InviteClient
  people: readonly CodingInvitable[]
  challenges: readonly Challenge[]
  plans: readonly RecentPlan[]
  setup: CodingPlan | null
  first: string | null
  cap: number
  onSent: (results: CodingInviteResult[]) => void
}) {
  const summaryId = useId()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(people.some((person) => person.applicationId === first) && first ? [first] : []),
  )
  const [phase, setPhase] = useState<'idle' | 'sending' | 'failed' | 'unpublished'>('idle')
  const draft = usePlanDraft(setup, null, challenges, cap, () => setPhase('idle'))
  const { plan } = draft
  const invited = people.filter((person) => chosen.has(person.applicationId))
  const way = useWay(invited)
  const preview = useInvitePreview(client, invited[0], plan)
  const each = plan ? (plan.budgetUsd ?? totalsOf(plan.challengeIds, challenges).budgetUsd) : 0
  const ready = plan !== null && invited.length > 0
  const send = () => {
    if (!plan || !invited.length || phase === 'sending') return
    setPhase('sending')
    client
      .sendCodingInvites(
        invited.map((person) => person.applicationId),
        plan,
        way.byEmail,
      )
      .then(onSent, (error: unknown) =>
        setPhase(error instanceof ApiError && error.status === 422 ? 'unpublished' : 'failed'),
      )
  }
  return (
    <form
      className="rc-invite"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <div className="rc-invite-main">
        <PeoplePicker
          people={people}
          chosen={chosen}
          disabled={phase === 'sending'}
          onChange={(next) => {
            setChosen(next)
            setPhase('idle')
          }}
        />
        <section className="rc-plan" aria-label={messages.coding.plan.title}>
          <header className="rc-plan-head">
            <h2 className="rc-plan-heading">{messages.coding.plan.title}</h2>
            <p className="rc-plan-intro">{messages.coding.plan.intro}</p>
          </header>
          <PlanFields
            draft={draft}
            challenges={challenges}
            setups={repeatable(plans, challenges, '')}
            disabled={phase === 'sending'}
          />
        </section>
      </div>
      <aside className="rc-invite-side" aria-labelledby={summaryId}>
        <section className="rc-plan">
          <h2 id={summaryId} className="rc-plan-heading">
            {messages.coding.plan.summary.title}
          </h2>
          {plan ? (
            <PlanSummary
              rows={[
                [text.people, String(invited.length)],
                ...planRows(plan, challenges),
                [text.total, formatDollars(each * invited.length)],
              ]}
            />
          ) : (
            <p className="rc-plan-hint">{text.noPlan}</p>
          )}
          <WayPicker state={way} />
          <Button type="submit" variant="primary" disabled={!ready || phase === 'sending'}>
            {phase === 'sending' ? text.sending : plural(invited.length, text.send)}
          </Button>
          {phase === 'failed' || phase === 'unpublished' ? (
            <p className="rc-error" role="alert">
              {phase === 'failed' ? text.failed : messages.coding.plan.unpublished}
            </p>
          ) : null}
          {plan && !invited.length ? <p className="rc-plan-hint">{text.noPeople}</p> : null}
        </section>
        {preview.status === 'idle' ? null : (
          <section className="rc-plan" aria-label={text.preview}>
            <h2 className="rc-plan-heading">{text.preview}</h2>
            {preview.status === 'ready' ? (
              <>
                <p className="rc-plan-message" lang={preview.notice.locale === 'en' ? 'en' : 'pt-BR'}>
                  {preview.notice.text}
                </p>
                <p className="rc-plan-hint">{interpolate(text.previewOf, { name: preview.name })}</p>
              </>
            ) : (
              <p className="rc-plan-hint">
                {preview.status === 'loading' ? messages.coding.plan.notice.loading : text.previewFailed}
              </p>
            )}
          </section>
        )}
      </aside>
    </form>
  )
}

export const planOfChallenge = (challenge: Challenge): CodingPlan => ({
  challengeIds: [challenge.id],
  minutes: suggestedMinutes([challenge.id], [challenge]),
  locale: 'pt',
  scheduledAt: null,
  format: 'home',
  model: null,
  budgetUsd: null,
})

export function CodingInvitePage() {
  const { client } = useRecruiting()
  const [params] = useSearchParams()
  const repeat = params.get('repeat')
  const first = params.get('application')
  const only = params.get('challenge')
  const load = useCallback(
    () =>
      Promise.all([
        client.listCodingInvitable(),
        client.listChallenges('active'),
        client.listRecentPlans().catch(() => []),
        client.getPrepKit(),
        repeat ? client.getCodingSetup(repeat).catch(() => null) : null,
      ]),
    [client, repeat],
  )
  const { state, reload } = useLoader(load)
  const [results, setResults] = useState<CodingInviteResult[] | null>(null)
  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])
  const setup = useMemo(() => {
    if (state.status !== 'ready') return null
    const [, challenges, , , plan] = state.data
    const single = challenges.find((challenge) => challenge.id === only)
    if (single) return planOfChallenge(single)
    return plan?.challengeIds.every((id) => challenges.some((challenge) => challenge.id === id)) ? plan : null
  }, [state, only])
  return (
    <>
      <CodingHeader place="invite" />
      {state.status === 'loading' ? (
        <BoardLoading eyebrow={messages.codingBoard.nav.title} title={text.title} shape="sections" tabs />
      ) : state.status === 'error' ? (
        <LoadError onRetry={reload} />
      ) : (
        <div className="e-body rc-board">
          <ModelHead eyebrow={messages.codingBoard.nav.title} title={text.title} summary={text.intro} />
          <CodingNav place="invite" />
          {(repeat || only) && !setup ? <p className="rc-plan-note">{text.setupGone}</p> : null}
          {results ? (
            <InviteResults
              results={results}
              people={state.data[0]}
              onAgain={() => {
                setResults(null)
                reload()
              }}
            />
          ) : state.data[0].length === 0 ? (
            <EmptyState icon={UsersThree} title={text.empty.title} text={text.empty.text} />
          ) : (
            <InviteForm
              client={client}
              people={state.data[0]}
              challenges={state.data[1]}
              plans={state.data[2]}
              setup={setup}
              first={first}
              cap={state.data[3].kit.personAiUsd}
              onSent={setResults}
            />
          )}
        </div>
      )}
    </>
  )
}
