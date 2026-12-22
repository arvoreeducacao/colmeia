import { Plus, Trash, WarningCircle } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { criteriaLimit } from '../../../../src/standout/model.js'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { keyFor } from '../leadership/rubric-edit.js'
import { messages as settingsMessages } from '../settings/messages.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import {
  loadStandoutSettings,
  type StandoutDraft,
  type StandoutSettings,
  saveStandoutSettings,
} from './api.js'
import { standoutMessages } from './messages.js'
import './standout.css'

const text = standoutMessages.settings

type Criterion = StandoutDraft['criteria'][number]

export function withCriteria(draft: StandoutDraft, criteria: Criterion[]): StandoutDraft {
  return { ...draft, criteria, minimum: Math.min(draft.minimum, criteria.length) }
}

export const sameDraft = (a: StandoutDraft, b: StandoutDraft) =>
  a.minimum === b.minimum && JSON.stringify(a.criteria) === JSON.stringify(b.criteria)

function CriterionRow({
  criterion,
  removable,
  onChange,
  onRemove,
}: {
  criterion: Criterion
  removable: boolean
  onChange: (change: Partial<Criterion>) => void
  onRemove: () => void
}) {
  const id = useId()
  const grow = useAutoGrow(criterion.detail)
  return (
    <li>
      <div className="so-crit-text">
        <label htmlFor={`${id}-name`} className="e-visually-hidden">
          {text.name}
        </label>
        <input
          id={`${id}-name`}
          className="so-crit-input so-crit-name"
          value={criterion.name}
          maxLength={criteriaLimit.name}
          placeholder={text.name}
          aria-invalid={!criterion.name.trim()}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <label htmlFor={`${id}-detail`} className="e-visually-hidden">
          {text.detail}
        </label>
        <textarea
          ref={grow}
          id={`${id}-detail`}
          className="so-crit-input so-crit-detail"
          rows={1}
          value={criterion.detail}
          maxLength={criteriaLimit.detail}
          placeholder={text.detail}
          onChange={(event) => onChange({ detail: event.target.value.replace(/\s*[\r\n]+\s*/g, ' ') })}
        />
      </div>
      <Button
        size="sm"
        variant="quiet"
        aria-label={interpolate(text.remove, { name: criterion.name || text.name })}
        disabled={!removable}
        onClick={onRemove}
      >
        <Trash aria-hidden="true" />
      </Button>
    </li>
  )
}

function statusOf({ enabled, changedBy, changedAt }: StandoutSettings): string {
  if (!enabled) return text.off
  return changedBy && changedAt
    ? interpolate(text.onBy, { name: changedBy, date: formatCalendarDate(changedAt.slice(0, 10), 'long') })
    : text.on
}

export function StandoutSettingsForm({
  settings,
  save,
}: {
  settings: StandoutSettings
  save: (draft: StandoutDraft) => Promise<StandoutSettings>
}) {
  const [saved, setSaved] = useState(settings)
  const [draft, setDraft] = useState<StandoutDraft>(settings)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { criteria } = draft
  const change = (next: StandoutDraft) => {
    setProblem(null)
    setDraft(next)
  }
  const send = async (enabled: boolean, from: StandoutDraft) => {
    if (from.criteria.some((criterion) => !criterion.name.trim())) {
      setProblem(text.empty)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      const next = await save({ enabled, criteria: from.criteria, minimum: from.minimum })
      setSaved(next)
      if (from === draft) setDraft(next)
    } catch (error) {
      setProblem(error instanceof ApiError && error.status === 422 ? text.forbidden : text.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="so-settings" aria-labelledby="so-settings-title">
      <header>
        <h2 className="so-settings-title" id="so-settings-title">
          {text.title}
          <HelpTip label={text.helpLabel} text={text.help} side="below" />
        </h2>
        <p className="so-lead">{text.lead}</p>
      </header>
      <ol className="e-card so-crit-list">
        {criteria.map((criterion) => (
          <CriterionRow
            key={criterion.key}
            criterion={criterion}
            removable={criteria.length > criteriaLimit.min}
            onChange={(part) =>
              change(
                withCriteria(
                  draft,
                  criteria.map((item) => (item.key === criterion.key ? { ...item, ...part } : item)),
                ),
              )
            }
            onRemove={() =>
              change(
                withCriteria(
                  draft,
                  criteria.filter((item) => item.key !== criterion.key),
                ),
              )
            }
          />
        ))}
      </ol>
      {criteria.length < criteriaLimit.max ? (
        <div>
          <Button
            size="sm"
            onClick={() => {
              const key = keyFor(
                text.newName,
                criteria.map((criterion) => criterion.key),
              )
              change(withCriteria(draft, [...criteria, { key, name: text.newName, detail: '' }]))
            }}
          >
            <Plus aria-hidden="true" />
            {text.add}
          </Button>
        </div>
      ) : null}
      <Select
        className="so-minimum"
        label={text.minimum}
        value={draft.minimum}
        options={criteria.map((_, index) => ({
          value: index + 1,
          label: interpolate(text.option, { count: index + 1, total: criteria.length }),
        }))}
        onChange={(minimum) => change({ ...draft, minimum })}
      />
      {problem ? (
        <p className="so-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="so-actions">
        {saved.enabled ? (
          <>
            <Button
              variant="primary"
              disabled={busy || sameDraft(draft, saved)}
              onClick={() => void send(true, draft)}
            >
              {busy ? text.saving : text.save}
            </Button>
            <Button disabled={busy} onClick={() => void send(false, saved)}>
              {text.stop}
            </Button>
          </>
        ) : (
          <Button variant="primary" disabled={busy} onClick={() => void send(true, draft)}>
            {busy ? text.saving : text.start}
          </Button>
        )}
        <span className="so-status" role="status">
          {statusOf(saved)}
        </span>
      </div>
    </section>
  )
}

export function StandoutSettingsPage() {
  const resource = useResource(loadStandoutSettings)
  return (
    <>
      <PageHeader title={settingsMessages.title} />
      <SettingsTabs />
      <div className="e-body">
        <ResourceView resource={resource} loading={text.loading} shape="list" rows={4} error={text.loadError}>
          {(settings) => <StandoutSettingsForm settings={settings} save={saveStandoutSettings} />}
        </ResourceView>
      </div>
    </>
  )
}
