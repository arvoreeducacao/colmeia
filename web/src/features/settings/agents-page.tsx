import { WarningCircle } from '@phosphor-icons/react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { EvidenceSources } from '../evidence/evidence-sources.js'
import { type Launch, type LaunchKey, loadLaunches, setLaunch } from './launches-api.js'
import { messages } from './messages.js'
import { SettingsTabs } from './settings-tabs.js'
import { SlackChannelsView } from './slack-channels.js'
import {
  addSlackChannel,
  loadSlackChannels,
  removeSlackChannel,
  type SlackChannels,
} from './slack-channels-api.js'

const t = messages.agents

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))

export function LaunchRow({
  launch,
  onSaved,
  children,
  nested = false,
}: {
  launch: Launch
  onSaved: (launches: Launch[]) => void
  children?: ReactNode
  nested?: boolean
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const copy = t.items[launch.key]
  const change = async (enabled: boolean) => {
    setState('busy')
    try {
      onSaved(await setLaunch(launch.key, enabled))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <li className={nested ? 'sg-agent is-nested' : 'sg-agent'}>
      <div className="sg-agent-text">
        <h3 className="sg-agent-title" id={`sg-agent-${launch.key}`}>
          {copy.title}
          {'rules' in copy ? (
            <HelpTip
              label={interpolate(t.rulesOf, { name: copy.title })}
              text={copy.rules}
              side={nested ? 'below' : 'above'}
            />
          ) : null}
        </h3>
        <p>{copy.does}</p>
        {'note' in copy ? <p className="sg-agent-reads">{copy.note}</p> : null}
        {'reads' in copy ? (
          <p className="sg-agent-reads">
            {copy.reads}
            <br />
            {copy.never} <Link to="/me/slack">{copy.link}</Link>
          </p>
        ) : null}
        {state === 'failed' ? (
          <p className="sg-agent-problem" role="alert">
            <WarningCircle aria-hidden="true" />
            {t.failed}
          </p>
        ) : null}
      </div>
      <div className="sg-agent-switch">
        <ChoiceGroup
          label={copy.title}
          choices={[
            { id: 'on', label: t.on },
            { id: 'off', label: t.off },
          ]}
          value={launch.enabled ? 'on' : 'off'}
          onChange={(value) => {
            const enabled = value === 'on'
            if (state === 'busy' || enabled === launch.enabled) return
            void change(enabled)
          }}
        />
        {launch.enabled && launch.changedAt ? (
          <span className="sg-agent-status">
            {interpolate(t.onSince, { date: formatCalendarDate(dayOf(launch.changedAt), 'long') })}
          </span>
        ) : null}
      </div>
      {children ? <div className="sg-agent-extra">{children}</div> : null}
    </li>
  )
}

function ClimateRow({
  launch,
  direct,
  onSaved,
}: {
  launch: Launch
  direct: Launch | undefined
  onSaved: (launches: Launch[]) => void
}) {
  const resource = useResource(loadSlackChannels)
  const [saved, setSaved] = useState<SlackChannels | null>(null)
  const slack = saved ?? (resource.status === 'ready' ? resource.data : null)
  const shown = slack?.available ? slack : null
  return (
    <LaunchRow launch={launch} onSaved={onSaved}>
      {shown ? (
        <SlackChannelsView
          data={shown}
          onAdd={addSlackChannel}
          onRemove={removeSlackChannel}
          onChange={setSaved}
        />
      ) : null}
      {launch.enabled && direct ? (
        <ul className="sg-agent-sub">
          <LaunchRow launch={direct} onSaved={onSaved} nested />
        </ul>
      ) : null}
    </LaunchRow>
  )
}

export function AgentsBody({
  launches,
  onSaved,
}: {
  launches: Launch[]
  onSaved: (launches: Launch[]) => void
}) {
  const order: LaunchKey[] = [
    'one_on_one_nudges',
    'feedback_confirmation',
    'peer_feedback',
    'weekly_checkin',
    'climate_signals',
  ]
  return (
    <section className="sg-agents" aria-labelledby="sg-agents-title">
      <header>
        <h2 id="sg-agents-title" className="sg-agents-heading">
          {t.heading}
        </h2>
        <p className="sg-agents-lead">{t.lead}</p>
      </header>
      <ul className="sg-agent-list">
        {order.flatMap((key) => {
          const launch = launches.find((item) => item.key === key)
          if (!launch) return []
          return key === 'climate_signals'
            ? [
                <ClimateRow
                  key={key}
                  launch={launch}
                  direct={launches.find((item) => item.key === 'slack_direct_climate')}
                  onSaved={onSaved}
                />,
              ]
            : [<LaunchRow key={key} launch={launch} onSaved={onSaved} />]
        })}
      </ul>
    </section>
  )
}

export function AgentsPage() {
  const resource = useResource(loadLaunches)
  const [saved, setSaved] = useState<Launch[] | null>(null)
  return (
    <>
      <PageHeader title={messages.title} />
      <SettingsTabs />
      <div className="e-body sg-agents-body">
        <ResourceView resource={resource} loading={t.loading} shape="switches" rows={4} error={t.failure}>
          {(launches) => <AgentsBody launches={saved ?? launches} onSaved={setSaved} />}
        </ResourceView>
        <EvidenceSources scope="company" />
      </div>
    </>
  )
}
