import { EnvelopeSimple, Info, PencilSimple, Plus } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { audienceSummary, planShort, planSummary } from './campaign-plan.js'
import {
  type CampaignAction,
  type CampaignView,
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
import { editCampaignRoute, newCampaignRoute } from './phishing-routes.js'
import './phishing.css'

export { phishingRoute } from './phishing-routes.js'

const funnelSteps: (keyof Funnel)[] = ['planned', 'sent', 'clicked', 'submitted', 'reported']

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
  board,
  onChanged,
}: {
  campaign: CampaignView
  board: Pick<PhishingBoard, 'scenarios' | 'teams' | 'positions'>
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
    (key) => board.scenarios.find((scenario) => scenario.key === key)?.label ?? key,
  )
  const meta = [
    audienceSummary(campaign.audience, board),
    planShort(campaign.plan),
    campaign.nextSendAt
      ? interpolate(text.campaigns.next, { date: formatMoment(campaign.nextSendAt) })
      : null,
    campaign.status !== 'finished' && campaign.nextRoundAt
      ? interpolate(text.campaigns.nextRound, { date: formatMoment(campaign.nextRoundAt) })
      : null,
  ].filter(Boolean)
  return (
    <li className="e-card ph-campaign">
      <div className="ph-campaign-head">
        <h3 className="ph-campaign-name">{campaign.name}</h3>
        <Chip outlined={campaign.status !== 'running'}>{text.campaigns.status[campaign.status]}</Chip>
      </div>
      <p className="e-muted ph-campaign-meta">{meta.join(' · ')}</p>
      <p className="e-muted ph-campaign-meta">{names.join(', ')}</p>
      {campaign.status === 'draft' ? null : <FunnelList funnel={campaign.funnel} />}
      {confirming ? (
        <div className="ph-confirm">
          <p>{interpolate(text.campaigns.confirmStart, { summary: planSummary(campaign.plan) })}</p>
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
          {campaign.status === 'draft' ? (
            <ButtonLink to={editCampaignRoute(campaign.id)}>
              <PencilSimple aria-hidden="true" />
              {text.campaigns.edit}
            </ButtonLink>
          ) : null}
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

export function PhishingBoardView({ board, onChanged }: { board: PhishingBoard; onChanged: () => void }) {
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
        {board.campaigns.length === 0 ? <p className="e-muted">{text.campaigns.empty}</p> : null}
        <ul className="ph-list">
          {board.campaigns.map((campaign) => (
            <CampaignCard key={campaign.id} campaign={campaign} board={board} onChanged={onChanged} />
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
  const resource = useResource(load)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadPhishing(signal)), [])
  return (
    <>
      <PageHeader
        title={text.title}
        actions={
          <>
            <ButtonLink to="/tracks">{text.back}</ButtonLink>
            {resource.status === 'ready' ? (
              <ButtonLink variant="primary" to={newCampaignRoute}>
                <Plus aria-hidden="true" />
                {text.campaigns.create}
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="table"
          error={{ title: text.loadError, ...text.failure }}
        >
          {(board) => <PhishingBoardView board={board} onChanged={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
