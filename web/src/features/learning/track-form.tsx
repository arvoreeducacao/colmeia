import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { localToday } from '../../ui/date.js'
import { DatePicker } from '../../ui/date-picker.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import type { TrackType } from './api.js'
import { onboardingType, type TrackDetails } from './build-api.js'
import { buildMessages } from './build-messages.js'
import { createTrackType, type EmailBoard, type TrackAudience } from './emails-api.js'
import { TextField } from './form-field.js'

const t = buildMessages.form

export type AudienceKind = TrackAudience['kind']
export type AudienceBoard = Pick<EmailBoard, 'teams' | 'positions'>

const newType = 'new:'

const kinds: AudienceKind[] = ['newcomers', 'everyone', 'leaders', 'security_trained', 'teams', 'positions']

export function audienceOf(kind: AudienceKind, initial: TrackAudience | null, today: string): TrackAudience {
  if (initial?.kind === kind) return initial
  if (kind === 'newcomers') return { kind, since: today }
  if (kind === 'teams') return { kind, teamIds: [] }
  if (kind === 'positions') return { kind, positionIds: [] }
  if (kind === 'people') return { kind, personIds: [] }
  return { kind }
}

export function detailsProblems(details: TrackDetails, typeName: string | null) {
  const { audience } = details
  return {
    ...(details.title.trim() ? {} : { title: t.problems.title }),
    ...(typeName !== null && !typeName.trim() ? { type: t.problems.type } : {}),
    ...(audience.kind === 'teams' && audience.teamIds.length === 0 ? { audience: t.problems.teams } : {}),
    ...(audience.kind === 'positions' && audience.positionIds.length === 0
      ? { audience: t.problems.positions }
      : {}),
  }
}

const toggled = (list: readonly string[], id: string, on: boolean) =>
  on ? [...new Set([...list, id])] : list.filter((item) => item !== id)

function AudienceChoices({
  audience,
  board,
  onChange,
}: {
  audience: TrackAudience
  board: AudienceBoard
  onChange: (audience: TrackAudience) => void
}) {
  if (audience.kind !== 'teams' && audience.kind !== 'positions') return null
  const options =
    audience.kind === 'teams'
      ? board.teams.map((team) => ({ id: team.id, label: team.name }))
      : board.positions.map((position) => ({ id: position.id, label: position.title }))
  if (options.length === 0) {
    return <p className="mo-muted">{audience.kind === 'teams' ? t.noTeams : t.noPositions}</p>
  }
  const picked = audience.kind === 'teams' ? audience.teamIds : audience.positionIds
  return (
    <fieldset className="lr-choices">
      <legend className="e-visually-hidden">{t.audiences[audience.kind]}</legend>
      {options.map((option) => (
        <Checkbox
          key={option.id}
          checked={picked.includes(option.id)}
          onChange={(on) =>
            onChange(
              audience.kind === 'teams'
                ? { kind: 'teams', teamIds: toggled(audience.teamIds, option.id, on) }
                : { kind: 'positions', positionIds: toggled(audience.positionIds, option.id, on) },
            )
          }
        >
          {option.label}
        </Checkbox>
      ))}
    </fieldset>
  )
}

export function TrackForm({
  initial,
  types,
  board,
  save,
  onClose,
}: {
  initial: TrackDetails | null
  types: readonly TrackType[]
  board: AudienceBoard
  save: (details: TrackDetails) => Promise<void>
  onClose: () => void
}) {
  const [details, setDetails] = useState<TrackDetails>(
    () =>
      initial ?? {
        title: '',
        type: onboardingType,
        required: true,
        dueOn: null,
        audience: audienceOf('newcomers', null, localToday()),
      },
  )
  const [typeName, setTypeName] = useState<string | null>(null)
  const [touched, setTouched] = useState(initial !== null)
  const [checked, setChecked] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const busy = state === 'busy'
  const found = detailsProblems(details, typeName)
  const problems: typeof found = checked ? found : {}
  const set = (patch: Partial<TrackDetails>) => setDetails((current) => ({ ...current, ...patch }))

  const chooseType = (type: string) => {
    setTypeName(type === newType ? '' : null)
    const arriving = type === onboardingType
    set({
      ...(type === newType ? {} : { type }),
      ...(touched
        ? {}
        : {
            required: arriving,
            audience: audienceOf(arriving ? 'newcomers' : 'everyone', null, localToday()),
          }),
    })
  }

  const setAudience = (audience: TrackAudience) => {
    setTouched(true)
    set({ audience })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (busy || Object.keys(found).length > 0) return
    setState('busy')
    try {
      const type = typeName === null ? details.type : (await createTrackType(typeName.trim())).id
      await save({ ...details, type, title: details.title.trim() })
    } catch {
      setState('failed')
    }
  }

  return (
    <form className="lr-form" noValidate onSubmit={(event) => void submit(event)}>
      <TextField
        label={t.name}
        maxLength={120}
        value={details.title}
        error={problems.title}
        onChange={(title) => set({ title })}
      />
      <div className="lr-field">
        <RadioGroup
          label={t.type}
          className="lr-type-options"
          value={typeName === null ? details.type : newType}
          onChange={chooseType}
          options={[
            ...types.map((type) => ({
              value: type.id,
              label: (
                <span className="lr-type-option">
                  {type.name}
                  {t.typeHints[type.id] ? <small>{t.typeHints[type.id]}</small> : null}
                </span>
              ),
            })),
            { value: newType, label: <span className="lr-type-option">{t.newType}</span> },
          ]}
        />
        {typeName === null ? null : (
          <TextField
            label={t.newTypeName}
            maxLength={40}
            value={typeName}
            error={problems.type}
            onChange={setTypeName}
          />
        )}
      </div>
      <div className="lr-field">
        <Select
          label={t.audience}
          value={details.audience.kind}
          error={problems.audience}
          hint={
            details.audience.kind === 'newcomers'
              ? interpolate(t.newcomersHint, { date: formatCalendarDate(details.audience.since, 'long') })
              : undefined
          }
          options={(initial?.audience.kind === 'people' ? [...kinds, 'people' as const] : kinds).map(
            (kind) => ({ value: kind, label: t.audiences[kind] }),
          )}
          onChange={(kind) => setAudience(audienceOf(kind, initial?.audience ?? null, localToday()))}
        />
        <AudienceChoices audience={details.audience} board={board} onChange={setAudience} />
      </div>
      <Checkbox
        checked={details.required}
        onChange={(required) => {
          setTouched(true)
          set({ required })
        }}
      >
        {t.required}
      </Checkbox>
      <DatePicker label={t.due} hint={t.dueHint} value={details.dueOn} onChange={(dueOn) => set({ dueOn })} />
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {buildMessages.failed}
        </p>
      ) : null}
      <div className="lr-form-actions">
        {initial ? null : (
          <Link className="lr-form-link" to="/tracks/new">
            {t.emails}
          </Link>
        )}
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {buildMessages.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {initial ? (busy ? t.saving : t.save) : busy ? t.creating : t.create}
        </Button>
      </div>
    </form>
  )
}
