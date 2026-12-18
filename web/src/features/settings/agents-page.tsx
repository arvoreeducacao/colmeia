import { WarningCircle } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Launch, type LaunchKey, loadLaunches, setLaunch } from './launches-api.js'
import { messages } from './messages.js'
import { SettingsTabs } from './settings-tabs.js'
import { SlackChannelsPanel } from './slack-channels.js'

const t = messages.agents

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))

function LaunchRow({ launch, onSaved }: { launch: Launch; onSaved: (launches: Launch[]) => void }) {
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
    <li className="sg-agent">
      <div className="sg-agent-text">
        <h3 className="sg-agent-title" id={`sg-agent-${launch.key}`}>
          {copy.title}
          <HelpTip label={interpolate(t.rulesOf, { name: copy.title })} text={copy.rules} />
        </h3>
        <p>{copy.does}</p>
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
            if (state !== 'busy' && (value === 'on') !== launch.enabled) void change(value === 'on')
          }}
        />
        {launch.enabled && launch.changedAt ? (
          <span className="sg-agent-status">
            {interpolate(t.onSince, { date: formatCalendarDate(dayOf(launch.changedAt), 'long') })}
          </span>
        ) : null}
      </div>
      {launch.key === 'climate_signals' ? (
        <div className="sg-agent-extra">
          <SlackChannelsPanel />
        </div>
      ) : null}
    </li>
  )
}

export function AgentsBody({
  launches,
  onSaved,
}: {
  launches: Launch[]
  onSaved: (launches: Launch[]) => void
}) {
  const order: LaunchKey[] = ['one_on_one_nudges', 'peer_feedback', 'weekly_checkin', 'climate_signals']
  return (
    <section className="e-card sg-agents" aria-labelledby="sg-agents-title">
      <header>
        <h2 id="sg-agents-title" className="sg-agents-heading">
          {t.heading}
        </h2>
        <p className="sg-agents-lead">{t.lead}</p>
      </header>
      <ul className="sg-agent-list">
        {order.flatMap((key) => {
          const launch = launches.find((item) => item.key === key)
          return launch ? [<LaunchRow key={key} launch={launch} onSaved={onSaved} />] : []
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
        <ResourceView resource={resource} loading={t.loading} shape="form" rows={3} error={t.failure}>
          {(launches) => <AgentsBody launches={saved ?? launches} onSaved={setSaved} />}
        </ResourceView>
      </div>
    </>
  )
}
