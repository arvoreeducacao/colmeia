import { WarningCircle } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type EvidenceSourceId,
  type EvidenceSourcesView,
  evidenceSources,
  loadEvidenceSources,
  saveEvidenceSources,
} from './api.js'
import { messages as t } from './messages.js'
import './evidence.css'

type Save = (scope: 'company' | 'team', sources: EvidenceSourceId[] | null) => Promise<EvidenceSourcesView>

export function EvidenceSourcesCard({
  view,
  scope,
  onSave = saveEvidenceSources,
  onSaved,
}: {
  view: EvidenceSourcesView
  scope: 'company' | 'team'
  onSave?: Save
  onSaved: (view: EvidenceSourcesView) => void
}) {
  const titleId = useId()
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const team = scope === 'team' ? view.team : null
  const inherits = scope === 'team' && team?.sources === null
  const chosen = scope === 'team' ? (team?.sources ?? view.company.sources) : view.company.sources
  const editable = scope === 'company' ? view.company.editable : team !== null
  const locked = !editable || inherits
  const save = async (sources: EvidenceSourceId[] | null) => {
    setState('busy')
    try {
      onSaved(await onSave(scope, sources))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  const toggle = (source: EvidenceSourceId, on: boolean) => {
    if (state === 'busy') return
    void save(evidenceSources.filter((item) => (item === source ? on : chosen.includes(item))))
  }
  return (
    <section className="e-card ev-sources" aria-labelledby={titleId}>
      <header className="ev-sources-head">
        <h2 id={titleId} className="ev-sources-title">
          {t.title}
          <HelpTip label={t.title} text={t.help} />
        </h2>
        <p className="e-muted">{t.lead[scope]}</p>
      </header>
      {scope === 'team' ? (
        <div className="ev-sources-choice">
          <ChoiceGroup
            label={t.teamChoice.label}
            choices={[
              { id: 'inherit', label: t.teamChoice.inherit },
              { id: 'own', label: t.teamChoice.own },
            ]}
            value={inherits ? 'inherit' : 'own'}
            onChange={(value) => {
              if (state === 'busy' || (value === 'inherit') === inherits) return
              void save(value === 'inherit' ? null : [...view.company.sources])
            }}
          />
        </div>
      ) : null}
      <ul className="ev-sources-list">
        {evidenceSources
          .filter((source) => !locked || chosen.includes(source))
          .map((source) => (
            <li key={source} className="ev-source">
              {locked ? (
                <span className="ev-source-name">{t.sources[source].name}</span>
              ) : (
                <Checkbox
                  checked={chosen.includes(source)}
                  onChange={(on) => toggle(source, on)}
                  aria-describedby={`${titleId}-${source}`}
                >
                  {t.sources[source].name}
                </Checkbox>
              )}
              <span id={`${titleId}-${source}`} className="ev-source-text e-muted">
                {t.sources[source].text}
              </span>
              {view.available[source] ? null : (
                <span className="ev-source-state">
                  <StatusDot status="idle" />
                  {t.notLinked}
                </span>
              )}
            </li>
          ))}
      </ul>
      {state === 'failed' ? (
        <p className="ev-sources-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
    </section>
  )
}

export function EvidenceSources({ scope }: { scope: 'company' | 'team' }) {
  const resource = useResource(loadEvidenceSources)
  const [saved, setSaved] = useState<EvidenceSourcesView | null>(null)
  return (
    <ResourceView resource={resource} loading={t.loading} shape="form" rows={2} error={t.failure}>
      {(view) => {
        const shown = saved ?? view
        if (scope === 'team' && !shown.team) return null
        return <EvidenceSourcesCard view={shown} scope={scope} onSaved={setSaved} />
      }}
    </ResourceView>
  )
}
