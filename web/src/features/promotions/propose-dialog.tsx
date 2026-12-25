import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { Button } from '../../ui/button.js'
import { localToday } from '../../ui/date.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Textarea } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import type { AdmissionRequest } from '../admission/api.js'
import { loadPromotions, openPromotion, promotionRoute } from './api.js'
import { messages } from './messages.js'
import { requestTextOf } from './view.js'

const t = messages.propose

export type PersonOption = { id: string; name: string }

export const MIN_TEXT = 8

export const openRequestOf = (
  requests: readonly Pick<AdmissionRequest, 'id' | 'personId' | 'closedAt'>[],
  personId: string | null,
): string | null =>
  personId
    ? (requests.find((request) => request.personId === personId && request.closedAt === null)?.id ?? null)
    : null

export function ProposeForm({
  people,
  requests,
  person = null,
  propose = openPromotion,
  onOpened,
  onClose,
}: {
  people: readonly PersonOption[]
  requests: readonly AdmissionRequest[]
  person?: PersonOption | null
  propose?: (personId: string, text: string) => Promise<string>
  onOpened: (requestId: string) => void
  onClose: () => void
}) {
  const [personId, setPersonId] = useState(person?.id ?? null)
  const [text, setText] = useState('')
  const [date, setDate] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const short = text.trim().length < MIN_TEXT
  const ids = useFieldIds({
    label: t.text,
    hint: t.textHint,
    error: tried && short ? t.missingText : undefined,
  })
  const already = openRequestOf(requests, personId)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || already) return
    setTried(true)
    if (!personId || short) return
    setBusy(true)
    setProblem(null)
    try {
      onOpened(await propose(personId, requestTextOf(text, date)))
    } catch (error) {
      setProblem(error instanceof ApiError && error.status === 403 ? t.forbidden : t.failed)
      setBusy(false)
    }
  }
  return (
    <form className="pr-form" noValidate onSubmit={(event) => void submit(event)}>
      {person ? null : (
        <Select
          label={t.person}
          placeholder={t.personPlaceholder}
          searchable
          value={personId}
          error={tried && !personId ? t.missingPerson : undefined}
          options={people.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={setPersonId}
        />
      )}
      {already ? (
        <p className="pr-note" role="status">
          {t.already} <Link to={promotionRoute(already)}>{t.seeOpen}</Link>
        </p>
      ) : (
        <>
          <div className="e-field">
            <FieldLabel ids={ids} label={t.text} />
            <Textarea
              id={ids.controlId}
              rows={4}
              maxLength={4000}
              value={text}
              placeholder={t.placeholder}
              aria-invalid={tried && short ? true : undefined}
              aria-describedby={ids.describedBy}
              onChange={(event) => setText(event.target.value)}
            />
            <FieldNotes ids={ids} hint={t.textHint} error={tried && short ? t.missingText : undefined} />
          </div>
          <DatePicker label={t.date} hint={t.dateHint} min={localToday()} value={date} onChange={setDate} />
          <p className="pr-note">{t.secret}</p>
        </>
      )}
      {problem ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="pr-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
        {already ? null : (
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t.sending : t.send}
          </Button>
        )}
      </div>
    </form>
  )
}

function ProposeBody({
  loadPeople,
  person,
  onOpened,
  onClose,
}: {
  loadPeople?: (signal: AbortSignal) => Promise<PersonOption[]>
  person?: PersonOption | null
  onOpened: (requestId: string) => void
  onClose: () => void
}) {
  const load = useCallback(
    (signal: AbortSignal) => Promise.all([loadPeople?.(signal) ?? [], loadPromotions(signal)]),
    [loadPeople],
  )
  const resource = useResource(load)
  if (resource.status === 'error')
    return (
      <p className="e-field-error" role="alert">
        {t.loadFailed}
      </p>
    )
  const [people, { requests }] = resource.status === 'ready' ? resource.data : [[], { requests: [] }]
  return (
    <ProposeForm people={people} requests={requests} person={person} onOpened={onOpened} onClose={onClose} />
  )
}

export function ProposeDialog({
  open,
  loadPeople,
  person = null,
  byPeopleTeam = false,
  onClose,
  onOpened,
}: {
  open: boolean
  loadPeople?: (signal: AbortSignal) => Promise<PersonOption[]>
  person?: PersonOption | null
  byPeopleTeam?: boolean
  onClose: () => void
  onOpened: (requestId: string) => void
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={person ? `${t.title} · ${person.name}` : t.title}
      description={byPeopleTeam ? t.descriptionPeople : t.description}
      className="pr-dialog"
    >
      {open ? (
        <ProposeBody loadPeople={loadPeople} person={person} onOpened={onOpened} onClose={onClose} />
      ) : null}
    </Dialog>
  )
}

export function ProposeButton({ person, byPeopleTeam }: { person: PersonOption; byPeopleTeam: boolean }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState<string | null>(null)
  if (sent)
    return (
      <Link className="pp-link" to={promotionRoute(sent)}>
        {t.seeOpen}
      </Link>
    )
  return (
    <>
      <Button size="sm" variant="tertiary" onClick={() => setOpen(true)}>
        {t.title}
      </Button>
      <ProposeDialog
        open={open}
        person={person}
        byPeopleTeam={byPeopleTeam}
        onClose={() => setOpen(false)}
        onOpened={(requestId) => {
          setOpen(false)
          setSent(requestId)
        }}
      />
    </>
  )
}
