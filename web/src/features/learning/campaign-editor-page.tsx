import { LockSimple } from '@phosphor-icons/react'
import { type ReactNode, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import {
  type EditorState,
  editorProblem,
  emailOptions,
  gapOptions,
  hourOptions,
  planSummary,
  recurrenceOptions,
  repeatOptions,
  weekOrder,
  windowOptions,
  withOption,
} from './campaign-plan.js'
import {
  type CampaignAudience,
  type CampaignPlan,
  type CampaignView,
  defaultPlan,
  loadPhishing,
  type PhishingBoard,
  saveCampaign,
} from './phishing-api.js'
import { phishingMessages } from './phishing-messages.js'
import { phishingRoute } from './phishing-routes.js'
import './phishing.css'

const text = phishingMessages.editor

export function initialState(board: PhishingBoard, campaign: CampaignView | null): EditorState {
  if (campaign) {
    return {
      name: campaign.name,
      audience: campaign.audience,
      scenarioKeys: campaign.scenarioKeys,
      plan: campaign.plan,
    }
  }
  return {
    name: '',
    audience: { kind: 'everyone' },
    scenarioKeys: board.scenarios.filter((scenario) => scenario.ready).map((scenario) => scenario.key),
    plan: defaultPlan,
  }
}

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="pe-row">
      <div className="pe-rule">
        {htmlFor ? (
          <label className="pe-rule-name" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="pe-rule-name">{label}</span>
        )}
        {hint ? <small className="e-muted">{hint}</small> : null}
      </div>
      <div className="pe-value">{children}</div>
    </div>
  )
}

function NumberSelect({
  id,
  value,
  options,
  label,
  disabled,
  onChange,
}: {
  id: string
  value: number
  options: readonly number[]
  label: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <Select
      id={id}
      className="pe-select"
      value={value}
      disabled={disabled}
      options={withOption(options, value).map((option) => ({ value: option, label: label(option) }))}
      onChange={onChange}
    />
  )
}

function toggled(list: readonly string[], id: string, on: boolean): string[] {
  return on ? [...new Set([...list, id])] : list.filter((item) => item !== id)
}

function AudienceField({
  board,
  audience,
  initial,
  onChange,
}: {
  board: PhishingBoard
  audience: CampaignAudience
  initial: CampaignAudience
  onChange: (audience: CampaignAudience) => void
}) {
  const kinds: CampaignAudience['kind'][] = ['everyone', 'security_trained', 'teams', 'positions']
  if (initial.kind === 'people') kinds.push('people')
  const choose = (kind: CampaignAudience['kind']) => {
    if (kind === 'teams') onChange({ kind, teamIds: audience.kind === 'teams' ? audience.teamIds : [] })
    else if (kind === 'positions') {
      onChange({ kind, positionIds: audience.kind === 'positions' ? audience.positionIds : [] })
    } else if (kind === 'people') onChange(initial)
    else if (kind === 'security_trained') onChange({ kind })
    else onChange({ kind: 'everyone' })
  }
  const options =
    audience.kind === 'teams'
      ? board.teams.map((team) => ({ id: team.id, label: team.name }))
      : board.positions.map((position) => ({ id: position.id, label: position.title }))
  const picked =
    audience.kind === 'teams' ? audience.teamIds : audience.kind === 'positions' ? audience.positionIds : []
  const pick = (id: string, on: boolean) => {
    if (audience.kind === 'teams') onChange({ kind: 'teams', teamIds: toggled(audience.teamIds, id, on) })
    if (audience.kind === 'positions') {
      onChange({ kind: 'positions', positionIds: toggled(audience.positionIds, id, on) })
    }
  }
  return (
    <fieldset className="pe-fieldset">
      <legend className="pe-sr">{text.rows.audience.label}</legend>
      <RadioGroup
        label={text.rows.audience.label}
        hideLabel
        look="pill"
        className="pe-seg"
        options={kinds.map((kind) => ({
          value: kind,
          label:
            kind === 'people'
              ? `${text.audience.people} (${initial.kind === 'people' ? initial.personIds.length : 0})`
              : text.audience[kind],
        }))}
        value={audience.kind}
        onChange={choose}
      />
      {audience.kind === 'security_trained' ? (
        <p className="e-muted ph-note">{plural(board.securityTrained, text.audience.trained)}</p>
      ) : null}
      {audience.kind === 'teams' || audience.kind === 'positions' ? (
        options.length === 0 ? (
          <p className="e-muted ph-note">
            {audience.kind === 'teams' ? text.audience.noTeams : text.audience.noPositions}
          </p>
        ) : (
          <div className="pe-checks">
            {options.map((option) => (
              <Checkbox
                key={option.id}
                className="ph-check"
                checked={picked.includes(option.id)}
                onChange={(on) => pick(option.id, on)}
              >
                {option.label}
              </Checkbox>
            ))}
          </div>
        )
      ) : null}
    </fieldset>
  )
}

export function CampaignEditor({
  board,
  campaign,
  onSaved,
  onCancel,
}: {
  board: PhishingBoard
  campaign: CampaignView | null
  onSaved: () => void
  onCancel: () => void
}) {
  const id = useId()
  const [initial] = useState(() => initialState(board, campaign))
  const [state, setState] = useState<EditorState>(initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const plan = state.plan
  const setPlan = (change: Partial<CampaignPlan>) =>
    setState((current) => ({ ...current, plan: { ...current.plan, ...change } }))
  const scenarios = board.scenarios.filter(
    (scenario) => scenario.ready || initial.scenarioKeys.includes(scenario.key),
  )
  const submit = async () => {
    const found = editorProblem(state)
    if (found) {
      setProblem(found)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await saveCampaign(campaign?.id ?? null, { ...state, name: state.name.trim() })
      onSaved()
    } catch {
      setProblem(text.failed)
      setBusy(false)
    }
  }
  const days = (count: number) => plural(count, text.days)
  const hour = (value: number) => interpolate(text.hour, { hour: value })
  return (
    <form
      className="pe"
      aria-labelledby={`${id}-title`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="pe-head">
        <div className="pe-title">
          <span className="pe-crumb e-muted">{text.crumb}</span>
          <h2 className="e-h2" id={`${id}-title`}>
            {campaign ? campaign.name : text.newTitle}
          </h2>
        </div>
        {campaign ? <Chip outlined>{text.draft}</Chip> : null}
        <span className="pe-spacer" />
        <div className="ph-actions">
          <Button disabled={busy} onClick={onCancel}>
            {text.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? text.saving : campaign ? text.save : text.create}
          </Button>
        </div>
      </div>
      <div className="pe-fixed">
        <span className="pe-fixed-title">
          {text.fixedLabel}
          <HelpTip label={text.fixedLabel} text={text.fixedHelp} />
        </span>
        <ul className="pe-chips">
          {text.fixed.map((rule) => (
            <li key={rule.label} className="pe-chip">
              <LockSimple aria-hidden="true" />
              <span className="e-muted">{rule.label}</span>
              {rule.value}
            </li>
          ))}
        </ul>
      </div>
      <div className="pe-tbl">
        <div className="pe-th" aria-hidden="true">
          <span>{text.columns.rule}</span>
          <span>{text.columns.value}</span>
        </div>
        <Row label={text.rows.name.label} hint={text.rows.name.hint} htmlFor={`${id}-name`}>
          <input
            id={`${id}-name`}
            className="ph-input"
            maxLength={80}
            value={state.name}
            placeholder={text.namePlaceholder}
            onChange={(event) => setState((current) => ({ ...current, name: event.target.value }))}
          />
        </Row>
        <Row label={text.rows.audience.label} hint={text.rows.audience.hint}>
          <AudienceField
            board={board}
            audience={state.audience}
            initial={initial.audience}
            onChange={(audience) => setState((current) => ({ ...current, audience }))}
          />
        </Row>
        <Row label={text.rows.scenarios.label} hint={text.rows.scenarios.hint}>
          <fieldset className="pe-fieldset">
            <legend className="pe-sr">{text.rows.scenarios.label}</legend>
            <div className="pe-checks">
              {scenarios.map((scenario) => (
                <Checkbox
                  key={scenario.key}
                  className="ph-check"
                  checked={state.scenarioKeys.includes(scenario.key)}
                  onChange={(on) =>
                    setState((current) => ({
                      ...current,
                      scenarioKeys: toggled(current.scenarioKeys, scenario.key, on),
                    }))
                  }
                >
                  {scenario.label}
                </Checkbox>
              ))}
            </div>
          </fieldset>
        </Row>
        <Row label={text.rows.emails.label} hint={text.rows.emails.hint} htmlFor={`${id}-emails`}>
          <NumberSelect
            id={`${id}-emails`}
            value={plan.emailsPerPerson}
            options={emailOptions}
            label={(count) => plural(count, text.emails)}
            onChange={(emailsPerPerson) => setPlan({ emailsPerPerson })}
          />
        </Row>
        <Row label={text.rows.gap.label} hint={text.rows.gap.hint} htmlFor={`${id}-gap`}>
          <NumberSelect
            id={`${id}-gap`}
            value={plan.gapDays}
            options={gapOptions}
            label={days}
            disabled={plan.emailsPerPerson === 1}
            onChange={(gapDays) => setPlan({ gapDays })}
          />
        </Row>
        <Row label={text.rows.window.label} hint={text.rows.window.hint} htmlFor={`${id}-window`}>
          <NumberSelect
            id={`${id}-window`}
            value={plan.windowDays}
            options={windowOptions}
            label={days}
            onChange={(windowDays) => setPlan({ windowDays })}
          />
        </Row>
        <Row label={text.rows.days.label} hint={text.rows.days.hint}>
          <fieldset className="pe-fieldset">
            <legend className="pe-sr">{text.rows.days.label}</legend>
            <div className="pe-seg pe-week">
              {weekOrder.map((day) => (
                <Checkbox
                  key={day}
                  look="pill"
                  aria-label={text.weekdays[day]}
                  checked={plan.sendDays.includes(day)}
                  onChange={(on) =>
                    setPlan({
                      sendDays: on
                        ? [...plan.sendDays, day].sort((a, b) => a - b)
                        : plan.sendDays.filter((item) => item !== day),
                    })
                  }
                >
                  {text.weekdaysShort[day]}
                </Checkbox>
              ))}
            </div>
          </fieldset>
        </Row>
        <Row label={text.rows.hours.label} hint={text.rows.hours.hint}>
          <div className="pe-hours">
            <label htmlFor={`${id}-from`}>{text.hourFrom}</label>
            <NumberSelect
              id={`${id}-from`}
              value={plan.startHour}
              options={hourOptions.slice(0, 24)}
              label={hour}
              onChange={(startHour) => setPlan({ startHour })}
            />
            <label htmlFor={`${id}-to`}>{text.hourTo}</label>
            <NumberSelect
              id={`${id}-to`}
              value={plan.endHour}
              options={hourOptions.slice(1)}
              label={hour}
              onChange={(endHour) => setPlan({ endHour })}
            />
          </div>
        </Row>
        <Row label={text.rows.repeat.label} hint={text.rows.repeat.hint} htmlFor={`${id}-repeat`}>
          <NumberSelect
            id={`${id}-repeat`}
            value={plan.repeatAfterDays}
            options={repeatOptions}
            label={(count) => (count === 0 ? text.repeatAny : days(count))}
            onChange={(repeatAfterDays) => setPlan({ repeatAfterDays })}
          />
        </Row>
        <Row label={text.rows.recurrence.label} hint={text.rows.recurrence.hint} htmlFor={`${id}-recurrence`}>
          <NumberSelect
            id={`${id}-recurrence`}
            value={plan.everyMonths}
            options={recurrenceOptions}
            label={(months) => text.recurrence[months] ?? String(months)}
            onChange={(everyMonths) => setPlan({ everyMonths })}
          />
        </Row>
      </div>
      <p className="pe-summary" aria-live="polite">
        {planSummary(plan)}
      </p>
      {problem ? (
        <p className="ph-error" role="alert">
          {problem}
        </p>
      ) : null}
    </form>
  )
}

export function CampaignEditorPage() {
  const { campaignId = null } = useParams()
  const navigate = useNavigate()
  const resource = useResource(loadPhishing)
  const back = () => navigate(phishingRoute)
  return (
    <>
      <PageHeader
        title={phishingMessages.title}
        actions={<ButtonLink to={phishingRoute}>{phishingMessages.backToBoard}</ButtonLink>}
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={phishingMessages.loading}
          shape="form"
          error={{ title: phishingMessages.loadError, ...phishingMessages.failure }}
        >
          {(board) => {
            const campaign = campaignId ? board.campaigns.find((item) => item.id === campaignId) : null
            if (campaignId && !campaign) return <p className="e-muted">{text.notFound}</p>
            if (campaign && campaign.status !== 'draft') return <p className="e-muted">{text.notDraft}</p>
            return <CampaignEditor board={board} campaign={campaign ?? null} onSaved={back} onCancel={back} />
          }}
        </ResourceView>
      </div>
    </>
  )
}
