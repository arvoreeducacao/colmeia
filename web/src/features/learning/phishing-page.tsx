import { EnvelopeSimple, Info, Plus } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import {
  type CampaignAction,
  type CampaignView,
  createCampaign,
  errorCode,
  type Funnel,
  loadPhishing,
  type PhishingBoard,
  type PhishingErrorCode,
  runCampaignAction,
  type ScenarioView,
  sendTest,
} from './phishing-api.js'
import { phishingMessages as text } from './phishing-messages.js'
import './phishing.css'

export const phishingRoute = '/tracks/phishing'

const funnelSteps: (keyof Funnel)[] = ['planned', 'sent', 'clicked', 'submitted', 'reported']
const windowOptions = [5, 10, 20, 30]

export function formatMoment(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
    .format(new Date(value))
    .replace('.', '')
}

export function actionsFor(status: CampaignView['status']): CampaignAction[] {
  if (status === 'draft') return ['start']
  if (status === 'running') return ['pause', 'finish']
  if (status === 'paused') return ['resume', 'finish']
  return []
}

export function sendingNote(sending: PhishingBoard['sending']): string {
  if (!sending.enabled) return text.sending.off
  return sending.testOnly ? text.sending.testOnly : text.sending.on
}

function FunnelList({ funnel }: { funnel: Funnel }) {
  return (
    <dl className="ph-funnel">
      {funnelSteps.map((step) => (
        <div key={step} className={`ph-step ph-${step}`}>
          <dt>{text.campaigns.funnel[step]}</dt>
          <dd className="e-num">{funnel[step]}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CampaignCard({
  campaign,
  scenarios,
  onChanged,
}: {
  campaign: CampaignView
  scenarios: ScenarioView[]
  onChanged: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<PhishingErrorCode | null>(null)
  const run = async (action: CampaignAction) => {
    setBusy(true)
    setProblem(null)
    try {
      await runCampaignAction(campaign.id, action)
      setConfirming(false)
      onChanged()
    } catch (error) {
      setProblem(errorCode(error))
    } finally {
      setBusy(false)
    }
  }
  const names = campaign.scenarioKeys.map(
    (key) => scenarios.find((scenario) => scenario.key === key)?.label ?? key,
  )
  const meta = [
    names.join(', '),
    plural(campaign.windowDays, text.campaigns.window),
    campaign.nextSendAt
      ? interpolate(text.campaigns.next, { date: formatMoment(campaign.nextSendAt) })
      : null,
  ].filter(Boolean)
  return (
    <li className="e-card ph-campaign">
      <div className="ph-campaign-head">
        <h3 className="ph-campaign-name">{campaign.name}</h3>
        <Chip outlined={campaign.status !== 'running'}>{text.campaigns.status[campaign.status]}</Chip>
      </div>
      <p className="e-muted ph-campaign-meta">{meta.join(' · ')}</p>
      {campaign.status === 'draft' ? null : <FunnelList funnel={campaign.funnel} />}
      {confirming ? (
        <div className="ph-confirm">
          <p>{interpolate(text.campaigns.confirmStart, { days: campaign.windowDays })}</p>
          <div className="ph-actions">
            <Button variant="primary" disabled={busy} onClick={() => void run('start')}>
              {text.campaigns.confirmYes}
            </Button>
            <Button disabled={busy} onClick={() => setConfirming(false)}>
              {text.campaigns.confirmNo}
            </Button>
          </div>
        </div>
      ) : actionsFor(campaign.status).length > 0 ? (
        <div className="ph-actions">
          {actionsFor(campaign.status).map((action) => (
            <Button
              key={action}
              variant={action === 'start' ? 'primary' : 'default'}
              disabled={busy}
              onClick={() => (action === 'start' ? setConfirming(true) : void run(action))}
            >
              {text.campaigns.actions[action]}
            </Button>
          ))}
        </div>
      ) : null}
      {problem ? (
        <p className="ph-error" role="alert">
          {text.campaigns.failed[problem]}
        </p>
      ) : null}
    </li>
  )
}

export function NewCampaignForm({
  scenarios,
  onCreated,
  onCancel,
}: {
  scenarios: ScenarioView[]
  onCreated: () => void
  onCancel: () => void
}) {
  const id = useId()
  const ready = scenarios.filter((scenario) => scenario.ready)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>(ready.map((scenario) => scenario.key))
  const [windowDays, setWindowDays] = useState(10)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const toggle = (key: string, on: boolean) =>
    setPicked((current) => (on ? [...current, key] : current.filter((item) => item !== key)))
  const submit = async () => {
    if (picked.length === 0) {
      setProblem(text.form.pickOne)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await createCampaign({ name: name.trim(), scenarioKeys: picked, windowDays })
      onCreated()
    } catch {
      setProblem(text.form.failed)
      setBusy(false)
    }
  }
  return (
    <form
      className="e-card ph-form"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <h3 className="ph-campaign-name" id={`${id}-title`}>
        {text.form.title}
      </h3>
      <label className="ph-label" htmlFor={`${id}-name`}>
        {text.form.name}
      </label>
      <input
        id={`${id}-name`}
        className="ph-input"
        required
        maxLength={80}
        value={name}
        placeholder={text.form.namePlaceholder}
        onChange={(event) => setName(event.target.value)}
      />
      <fieldset className="ph-fieldset">
        <legend className="ph-label">{text.form.scenarios}</legend>
        {ready.map((scenario) => (
          <label key={scenario.key} className="ph-check">
            <input
              type="checkbox"
              checked={picked.includes(scenario.key)}
              onChange={(event) => toggle(scenario.key, event.target.checked)}
            />
            {scenario.label}
          </label>
        ))}
      </fieldset>
      <label className="ph-label" htmlFor={`${id}-window`}>
        {text.form.window}
      </label>
      <select
        id={`${id}-window`}
        className="ph-input"
        value={windowDays}
        onChange={(event) => setWindowDays(Number(event.target.value))}
      >
        {windowOptions.map((days) => (
          <option key={days} value={days}>
            {interpolate(text.form.days, { count: days })}
          </option>
        ))}
      </select>
      <p className="e-muted ph-note">{text.form.audience}</p>
      {problem ? (
        <p className="ph-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="ph-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? text.form.saving : text.form.save}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          {text.form.cancel}
        </Button>
      </div>
    </form>
  )
}

export function ScenarioCard({ scenario }: { scenario: ScenarioView }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const test = async () => {
    setBusy(true)
    setNote(null)
    try {
      const result = await sendTest(scenario.key)
      setNote({
        text: result.dryRun
          ? text.scenarios.testLogged
          : interpolate(text.scenarios.testSent, { to: result.to }),
        error: false,
      })
    } catch {
      setNote({ text: text.scenarios.testFailed, error: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="e-card ph-scenario">
      <div className="ph-campaign-head">
        <h3 className="ph-scenario-name">
          <EnvelopeSimple aria-hidden="true" />
          {scenario.label}
        </h3>
        <Chip outlined={!scenario.ready}>
          {scenario.ready ? text.scenarios.ready : text.scenarios.notReady}
        </Chip>
      </div>
      <p className="e-muted ph-from">
        {scenario.fromAddress} · {text.scenarios.difficulty[scenario.difficulty] ?? scenario.difficulty}
      </p>
      {scenario.ready ? (
        <Button size="sm" disabled={busy} onClick={() => void test()}>
          {busy ? text.scenarios.testing : text.scenarios.test}
        </Button>
      ) : null}
      {note ? (
        <p className={note.error ? 'ph-error' : 'ph-ok'} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
    </li>
  )
}

export function PhishingBoardView({
  board,
  creating,
  onCreating,
  onChanged,
}: {
  board: PhishingBoard
  creating: boolean
  onCreating: (creating: boolean) => void
  onChanged: () => void
}) {
  return (
    <div className="ph">
      <p className="ph-sending">
        <Info aria-hidden="true" />
        {sendingNote(board.sending)}
      </p>
      <section aria-labelledby="ph-campaigns">
        <h2 className="e-h2 ph-h" id="ph-campaigns">
          {text.campaigns.title}
          <HelpTip label={text.campaigns.helpLabel} text={text.campaigns.help} />
        </h2>
        {creating ? (
          <NewCampaignForm
            scenarios={board.scenarios}
            onCancel={() => onCreating(false)}
            onCreated={() => {
              onCreating(false)
              onChanged()
            }}
          />
        ) : null}
        {board.campaigns.length === 0 && !creating ? <p className="e-muted">{text.campaigns.empty}</p> : null}
        <ul className="ph-list">
          {board.campaigns.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              scenarios={board.scenarios}
              onChanged={onChanged}
            />
          ))}
        </ul>
      </section>
      <section aria-labelledby="ph-scenarios">
        <h2 className="e-h2 ph-h" id="ph-scenarios">
          {text.scenarios.title}
          <HelpTip label={text.scenarios.helpLabel} text={text.scenarios.help} />
        </h2>
        <ul className="ph-grid">
          {board.scenarios.map((scenario) => (
            <ScenarioCard key={scenario.key} scenario={scenario} />
          ))}
        </ul>
      </section>
    </div>
  )
}

export function PhishingPage() {
  const [load, setLoad] = useState(() => loadPhishing)
  const [creating, setCreating] = useState(false)
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadPhishing(signal)), [])
  return (
    <>
      <PageHeader
        title={text.title}
        actions={
          <>
            <ButtonLink to="/tracks">{text.back}</ButtonLink>
            {resource.status === 'ready' && !creating ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus aria-hidden="true" />
                {text.campaigns.create}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={text.loading}
          error={{ title: text.loadError, ...text.failure }}
        >
          {(board) => (
            <PhishingBoardView
              board={board}
              creating={creating}
              onCreating={setCreating}
              onChanged={reload}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
