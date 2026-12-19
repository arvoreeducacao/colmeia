import { Plus, X } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useId, useMemo, useRef, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { DurationInput, durationText, parseDuration } from '../../ui/duration-input.js'
import { Input } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadPeople } from '../people/load.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import {
  type ClockSettings,
  loadClockSettings,
  type SettingsView,
  saveClockSettings,
  savePersonRule,
} from './clock-api.js'
import { clockText } from './clock-messages.js'
import { dayAndMonth, localTimeOf, todayIn } from './format.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.settings
const weekOrder = [1, 2, 3, 4, 5, 6, 0]

type Draft = {
  startsOn: string | null
  contractTypes: string[]
  withoutContract: boolean
  weekday: string[]
  tolerance: string
  minimumBreak: string
  overtime: ClockSettings['overtime']
  employers: { name: string; taxId: string }[]
  softwareRegistration: string
}

export function draftOf(settings: ClockSettings): Draft {
  return {
    startsOn: settings.startsOn,
    contractTypes: settings.contractTypes,
    withoutContract: settings.withoutContract,
    weekday: settings.weekdayMinutes.map(durationText),
    tolerance: String(settings.toleranceMinutes),
    minimumBreak: String(settings.minimumBreakMinutes),
    overtime: settings.overtime,
    employers: settings.employers,
    softwareRegistration: settings.softwareRegistration ?? '',
  }
}

export type DraftErrors = Partial<Record<'weekday' | 'tolerance' | 'minimumBreak' | 'employers', string>>

function minutesField(value: string, max: number): number | null {
  if (!/^\d{1,3}$/.test(value.trim())) return null
  const number = Number(value)
  return number <= max ? number : null
}

export function settingsOf(draft: Draft): { settings: ClockSettings } | { errors: DraftErrors } {
  const errors: DraftErrors = {}
  const weekdayMinutes = draft.weekday.map(parseDuration)
  if (weekdayMinutes.some((value) => value === null)) errors.weekday = t.errors.hours
  const tolerance = minutesField(draft.tolerance, 60)
  if (tolerance === null) errors.tolerance = interpolate(t.errors.minutes, { max: 60 })
  const minimumBreak = minutesField(draft.minimumBreak, 240)
  if (minimumBreak === null) errors.minimumBreak = interpolate(t.errors.minutes, { max: 240 })
  const employers = draft.employers.map((item) => ({ name: item.name.trim(), taxId: item.taxId.trim() }))
  if (employers.some((item) => !item.name || !item.taxId)) errors.employers = t.errors.employer
  if (Object.keys(errors).length > 0) return { errors }
  return {
    settings: {
      startsOn: draft.startsOn,
      contractTypes: draft.contractTypes,
      withoutContract: draft.withoutContract,
      weekdayMinutes: weekdayMinutes.map((value) => value ?? 0),
      toleranceMinutes: tolerance ?? 0,
      minimumBreakMinutes: minimumBreak ?? 0,
      overtime: draft.overtime,
      employers,
      softwareRegistration: draft.softwareRegistration.trim() || null,
    },
  }
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="ck-set" aria-labelledby={id}>
      <div className="ck-set-about">
        <h3 id={id}>{title}</h3>
        <p className="ck-muted">{text}</p>
      </div>
      <div className="ck-set-fields">{children}</div>
    </section>
  )
}

function ExceptionAdder({
  taken,
  onAdd,
}: {
  taken: ReadonlySet<string>
  onAdd: (personId: string, punches: boolean) => Promise<void>
}) {
  const w = t.who
  const [open, setOpen] = useState(false)
  const [personId, setPersonId] = useState<string | null>(null)
  const [rule, setRule] = useState<'punches' | 'skips'>('punches')
  const [busy, setBusy] = useState(false)
  const people = useResource(loadPeople)
  const options = useMemo(
    () =>
      people.status === 'ready'
        ? people.data.rows
            .filter((row) => row.group !== 'left' && !taken.has(row.id))
            .map((row) => ({ value: row.id, label: row.preferredName ?? row.name }))
        : [],
    [people, taken],
  )
  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus weight="bold" aria-hidden="true" />
        {w.add}
      </Button>
    )
  }
  return (
    <div className="ck-exc-new">
      <Select
        label={w.person}
        size="sm"
        options={options}
        value={personId}
        searchable
        onChange={setPersonId}
      />
      <RadioGroup
        label={w.rule}
        options={[
          { value: 'punches' as const, label: w.punches },
          { value: 'skips' as const, label: w.skips },
        ]}
        value={rule}
        onChange={setRule}
      />
      <div className="ck-exc-new-actions">
        <Button size="sm" variant="tertiary" onClick={() => setOpen(false)} disabled={busy}>
          {w.cancel}
        </Button>
        <Button
          size="sm"
          disabled={!personId || busy}
          onClick={async () => {
            if (!personId) return
            setBusy(true)
            try {
              await onAdd(personId, rule === 'punches')
              setOpen(false)
              setPersonId(null)
            } finally {
              setBusy(false)
            }
          }}
        >
          {w.save}
        </Button>
      </div>
    </div>
  )
}

export function ClockSettingsForm({
  view,
  onSaved,
}: {
  view: SettingsView
  onSaved: (view: SettingsView) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(() => draftOf(view.settings))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [employerKeys, setEmployerKeys] = useState(() => draft.employers.map((_, index) => index))
  const nextEmployer = useRef(employerKeys.length)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const toggleType = (name: string, on: boolean) =>
    set(
      'contractTypes',
      on ? [...draft.contractTypes, name] : draft.contractTypes.filter((item) => item !== name),
    )
  const changeRule = async (personId: string, punches: boolean | null) => {
    setState('busy')
    try {
      onSaved(await savePersonRule(personId, { punches, weekdayMinutes: null }))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const result = settingsOf(draft)
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    setErrors({})
    setState('busy')
    try {
      onSaved(await saveClockSettings(result.settings))
      setState('idle')
      setSavedAt(localTimeOf(new Date().toISOString()))
    } catch {
      setState('failed')
    }
  }
  const w = t.who
  const s = t.schedule
  const r = t.receipt
  return (
    <form className="ck-settings" onSubmit={(event) => void submit(event)} noValidate>
      <Section title={t.start.title} text={t.start.text}>
        <DatePicker
          label={t.start.label}
          hint={t.start.hint}
          value={draft.startsOn}
          onChange={(value) => set('startsOn', value)}
        />
      </Section>

      <Section title={w.title} text={w.text}>
        <fieldset className="ck-checks">
          <legend className="e-label">{w.types}</legend>
          {view.contractTypes.length === 0 ? <p className="ck-muted">{w.noTypes}</p> : null}
          {view.contractTypes.map((type) => (
            <Checkbox
              key={type.name}
              checked={draft.contractTypes.some((item) => item.toLowerCase() === type.name.toLowerCase())}
              onChange={(on) => toggleType(type.name, on)}
            >
              {type.name}
              <span className="ck-muted e-num"> · {plural(type.count, w.count)}</span>
            </Checkbox>
          ))}
          <Checkbox checked={draft.withoutContract} onChange={(on) => set('withoutContract', on)}>
            {w.withoutContract}
            <span className="ck-muted e-num"> · {plural(view.withoutContractCount, w.count)}</span>
          </Checkbox>
        </fieldset>
        <div className="ck-exc">
          <span className="e-label">{w.exceptions}</span>
          {view.exceptions.length === 0 ? <p className="ck-muted">{w.noExceptions}</p> : null}
          <ul className="ck-exc-list">
            {view.exceptions.map((item) => (
              <li key={item.personId}>
                <span>
                  <b>{item.name}</b>
                  <span className="ck-muted"> · {item.contractType ?? w.noType}</span>
                </span>
                <span className="ck-muted">{item.punches === false ? w.skips : w.punches}</span>
                <Button
                  variant="tertiary"
                  size="sm"
                  aria-label={interpolate(w.remove, { name: item.name })}
                  title={interpolate(w.remove, { name: item.name })}
                  disabled={state === 'busy'}
                  onClick={() => void changeRule(item.personId, null)}
                >
                  <X weight="bold" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <ExceptionAdder
            taken={new Set(view.exceptions.map((item) => item.personId))}
            onAdd={(personId, punches) => changeRule(personId, punches)}
          />
        </div>
        <p className="ck-result" role="status">
          <StatusDot status="idle" />
          {plural(view.punchingCount, w.result)}
        </p>
      </Section>

      <Section title={s.title} text={s.text}>
        <fieldset className="ck-week">
          <legend className="e-visually-hidden">{s.title}</legend>
          {weekOrder.map((day) => (
            <DurationInput
              key={day}
              label={s.weekdays[day] ?? ''}
              aria-label={interpolate(s.weekdayLabel, { day: s.weekdays[day] ?? '' })}
              emptyText={s.dayOff}
              invalid={errors.weekday !== undefined && parseDuration(draft.weekday[day] ?? '') === null}
              value={draft.weekday[day] ?? ''}
              onChange={(value) =>
                set(
                  'weekday',
                  draft.weekday.map((item, index) => (index === day ? value : item)),
                )
              }
            />
          ))}
        </fieldset>
        {errors.weekday ? <p className="e-field-error">{errors.weekday}</p> : null}
        <div className="ck-row2">
          <label className="e-field" htmlFor={`${id}-tolerance`}>
            <span className="e-label">{s.tolerance}</span>
            <Input
              id={`${id}-tolerance`}
              inputMode="numeric"
              className="e-num ck-short-input"
              value={draft.tolerance}
              aria-invalid={errors.tolerance ? true : undefined}
              onChange={(event) => set('tolerance', event.target.value)}
            />
            {errors.tolerance ? <span className="e-field-error">{errors.tolerance}</span> : null}
          </label>
          <label className="e-field" htmlFor={`${id}-break`}>
            <span className="e-label">{s.break}</span>
            <Input
              id={`${id}-break`}
              inputMode="numeric"
              className="e-num ck-short-input"
              value={draft.minimumBreak}
              aria-invalid={errors.minimumBreak ? true : undefined}
              onChange={(event) => set('minimumBreak', event.target.value)}
            />
            {errors.minimumBreak ? <span className="e-field-error">{errors.minimumBreak}</span> : null}
          </label>
        </div>
        <RadioGroup
          label={s.overtime}
          options={(['payroll', 'hour_bank'] as const).map((value) => ({
            value,
            label: s.overtimeOptions[value],
          }))}
          value={draft.overtime}
          onChange={(value) => set('overtime', value)}
        />
      </Section>

      {view.source === 'colmeia' ? (
        <Section title={r.title} text={r.text}>
          {draft.employers.map((item, index) => (
            <div className="ck-employer" key={`${id}-employer-${employerKeys[index] ?? index}`}>
              <label className="e-field" htmlFor={`${id}-employer-${index}`}>
                <span className="e-label">{r.employer}</span>
                <Input
                  id={`${id}-employer-${index}`}
                  value={item.name}
                  maxLength={120}
                  onChange={(event) =>
                    set(
                      'employers',
                      draft.employers.map((current, at) =>
                        at === index ? { ...current, name: event.target.value } : current,
                      ),
                    )
                  }
                />
              </label>
              <label className="e-field" htmlFor={`${id}-tax-${index}`}>
                <span className="e-label">{r.taxId}</span>
                <Input
                  id={`${id}-tax-${index}`}
                  className="e-num"
                  value={item.taxId}
                  maxLength={40}
                  onChange={(event) =>
                    set(
                      'employers',
                      draft.employers.map((current, at) =>
                        at === index ? { ...current, taxId: event.target.value } : current,
                      ),
                    )
                  }
                />
              </label>
              <Button
                variant="tertiary"
                size="sm"
                aria-label={interpolate(r.remove, { name: item.name || r.employer })}
                title={interpolate(r.remove, { name: item.name || r.employer })}
                onClick={() => {
                  set(
                    'employers',
                    draft.employers.filter((_, at) => at !== index),
                  )
                  setEmployerKeys((current) => current.filter((_, at) => at !== index))
                }}
              >
                <X weight="bold" aria-hidden="true" />
              </Button>
            </div>
          ))}
          {errors.employers ? <p className="e-field-error">{errors.employers}</p> : null}
          <Button
            size="sm"
            onClick={() => {
              set('employers', [...draft.employers, { name: '', taxId: '' }])
              const key = nextEmployer.current
              nextEmployer.current += 1
              setEmployerKeys((current) => [...current, key])
            }}
          >
            <Plus weight="bold" aria-hidden="true" />
            {r.add}
          </Button>
          <label className="e-field" htmlFor={`${id}-registration`}>
            <span className="e-label">{r.registration}</span>
            <Input
              id={`${id}-registration`}
              value={draft.softwareRegistration}
              maxLength={60}
              aria-describedby={`${id}-registration-hint`}
              onChange={(event) => set('softwareRegistration', event.target.value)}
            />
            <span id={`${id}-registration-hint`} className="e-field-hint">
              {r.registrationHint}
            </span>
          </label>
        </Section>
      ) : null}

      <div className="ck-save">
        {state === 'failed' ? (
          <p className="e-field-error" role="alert">
            {t.errors.failed}
          </p>
        ) : savedAt ? (
          <p className="ck-muted" role="status">
            {interpolate(t.saved, { time: savedAt })}
          </p>
        ) : null}
        <Button type="submit" variant="primary" disabled={state === 'busy'}>
          {state === 'busy' ? t.saving : t.save}
        </Button>
      </div>
    </form>
  )
}

function readAt(iso: string): string {
  return interpolate(t.connection.lastReadAt, {
    date: dayAndMonth(todayIn('America/Sao_Paulo', new Date(iso))),
    time: localTimeOf(iso),
  })
}

export function ExternalConnection({ view }: { view: SettingsView }) {
  const c = t.connection
  const connection = view.connection
  const status = !connection?.configured
    ? 'off'
    : connection.error
      ? 'failed'
      : connection.lastReadAt
        ? 'connected'
        : 'waiting'
  return (
    <div className="ck-settings">
      <Section title={c.title} text={c.text}>
        <dl className="ck-numbers ck-connection">
          <div>
            <dt>{c.status}</dt>
            <dd className="ck-status">
              <StatusDot status={status === 'connected' ? 'ok' : status === 'failed' ? 'risk' : 'idle'} />
              {c[status]}
            </dd>
          </div>
          <div>
            <dt>{c.lastRead}</dt>
            <dd className="e-num">{connection?.lastReadAt ? readAt(connection.lastReadAt) : c.never}</dd>
          </div>
          {connection?.error ? (
            <div>
              <dt>{c.error}</dt>
              <dd>{connection.error}</dd>
            </div>
          ) : null}
        </dl>
        {status === 'off' ? <p className="ck-muted">{c.offText}</p> : null}
      </Section>
      {connection?.lastReadAt ? (
        <Section title={c.who} text={c.whoText}>
          <p className="ck-sentence">{plural(view.punchingCount, t.connectionPeople)}</p>
        </Section>
      ) : null}
    </div>
  )
}

export function ClockSettingsPage() {
  const { resource } = useReloadable(() => loadClockSettings)
  const [saved, setSaved] = useState<SettingsView | null>(null)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        <SettingsTabs />
        <ResourceView
          resource={resource}
          loading={clockText.loading}
          shape="groups"
          rows={2}
          error={{ ...clockText.failure, title: t.loadError }}
        >
          {(view) =>
            view.source === 'external' ? (
              <ExternalConnection view={view} />
            ) : (
              <ClockSettingsForm view={saved ?? view} onSaved={setSaved} />
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
