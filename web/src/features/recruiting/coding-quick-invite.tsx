import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { Select } from '../../ui/select.js'
import type { RecruitingClient } from './api/client.js'
import type {
  Challenge,
  CodingInvitable,
  CodingInviteOutcome,
  CodingPlan,
  RecentPlan,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { codingInvitePath } from './coding-nav.js'
import { formatChoices, modelLabel, repeatable, titleOf, totalsOf } from './coding-plan-form.js'
import { useWay, WayPicker } from './coding-way.js'
import { messages } from './messages.js'
import { useLoader } from './use-loader.js'

const text = messages.codingInvite
const plan = messages.coding.plan

export type QuickInviteClient = Pick<
  RecruitingClient,
  'listCodingInvitable' | 'listChallenges' | 'listRecentPlans' | 'sendCodingInvites'
>

export function QuickInviteForm({
  client,
  people,
  challenges,
  setups,
  onSent,
}: {
  client: Pick<QuickInviteClient, 'sendCodingInvites'>
  people: readonly CodingInvitable[]
  challenges: readonly Challenge[]
  setups: readonly RecentPlan[]
  onSent: () => void
}) {
  const [person, setPerson] = useState<string | null>(null)
  const [setupId, setSetupId] = useState(setups[0]?.trialId ?? null)
  const setup = setups.find((item) => item.trialId === setupId) ?? null
  const [format, setFormat] = useState<CodingPlan['format']>(setup?.format ?? 'home')
  const [outcome, setOutcome] = useState<{ name: string; result: CodingInviteOutcome } | null>(null)
  const [sending, setSending] = useState(false)
  const chosen = people.find((item) => item.applicationId === person)
  const way = useWay(chosen ? [chosen] : [])
  const send = () => {
    if (!chosen || !setup || sending) return
    const { trialId: _trial, openingTitle: _opening, ...terms } = setup
    setSending(true)
    setOutcome(null)
    client
      .sendCodingInvites([chosen.applicationId], { ...terms, format, scheduledAt: null }, way.byEmail)
      .then(
        ([result]) => result?.outcome ?? 'failed',
        () => 'failed' as const,
      )
      .then((result) => {
        setSending(false)
        setOutcome({ name: chosen.candidateName, result })
        if (result === 'sent' || result === 'waiting_reply') {
          setPerson(null)
          onSent()
        }
      })
  }
  return (
    <form
      className="rc-quick-invite"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <Select
        label={text.quick.person}
        placeholder={text.quick.personPlaceholder}
        searchable
        options={people.map((item) => ({
          value: item.applicationId,
          label: `${item.candidateName} · ${item.openingTitle}`,
        }))}
        value={person}
        onChange={setPerson}
      />
      <Select
        label={text.quick.setup}
        options={setups.map((item) => ({
          value: item.trialId,
          label: item.challengeIds.map((id) => titleOf(id, challenges)).join(', '),
        }))}
        value={setupId}
        onChange={(next) => {
          setSetupId(next)
          setFormat(setups.find((item) => item.trialId === next)?.format ?? 'home')
        }}
      />
      <ChoiceGroup label={plan.format} choices={formatChoices} value={format} onChange={setFormat} />
      <WayPicker state={way} />
      <Button type="submit" variant="primary" disabled={!person || !setup || sending}>
        {sending ? text.sending : text.quick.send}
      </Button>
      {setup ? (
        <p className="rc-plan-hint e-num">
          {interpolate(text.quick.terms, {
            minutes: setup.minutes,
            locale: plan.locales[setup.locale],
            model: modelLabel(setup.model),
            budget: formatDollars(setup.budgetUsd ?? totalsOf(setup.challengeIds, challenges).budgetUsd),
          })}
        </p>
      ) : null}
      <p
        className={outcome && outcome.result !== 'sent' ? 'rc-plan-hint rc-error' : 'rc-plan-hint'}
        role="status"
      >
        {outcome
          ? interpolate(text.quick.outcome, { name: outcome.name, result: text.outcomes[outcome.result] })
          : null}
      </p>
    </form>
  )
}

export function QuickInvite({ client, onSent }: { client: QuickInviteClient; onSent: () => void }) {
  const load = useCallback(
    () =>
      Promise.all([client.listCodingInvitable(), client.listChallenges('active'), client.listRecentPlans()]),
    [client],
  )
  const { state } = useLoader(load)
  if (state.status !== 'ready') return null
  const [people, challenges, plans] = state.data
  const setups = repeatable(plans, challenges, '')
  if (!people.length || !setups.length) return null
  return (
    <section className="rc-board-section" aria-label={text.quick.title}>
      <header>
        <h2 className="rc-h">{text.quick.title}</h2>
        <Link className="rc-board-more" to={codingInvitePath}>
          {text.quick.more}
        </Link>
      </header>
      <QuickInviteForm
        client={client}
        people={people}
        challenges={challenges}
        setups={setups}
        onSent={onSent}
      />
    </section>
  )
}
