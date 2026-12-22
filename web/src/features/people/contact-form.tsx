import { useState } from 'react'
import { type ContactInput, contactRules, mayBeEmpty } from '../../../../src/profile/contact.js'
import { type ProfileFieldName, profileFieldNames } from '../../../../src/profile/fields.js'
import type { Personal } from '../../../../src/profile/personal.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { DatePicker } from '../../ui/date-picker.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Textarea } from '../../ui/input.js'
import { FormShell } from './form-shell.js'
import { formatPhone, localToday } from './format.js'
import { messages as peopleMessages } from './messages.js'
import { messages } from './records-messages.js'
import { TextField } from './text-field.js'

const text = messages.contact
const labels = peopleMessages.person.fields

export type ContactDraft = Record<ProfileFieldName, string>

export function contactDraft(fields: Personal['fields']): ContactDraft {
  const stored = (name: ProfileFieldName) => fields.find((field) => field.field === name)?.value ?? ''
  return {
    phone: formatPhone(stored('phone')),
    birth_date: stored('birth_date'),
    address: stored('address'),
    emergency_contact: stored('emergency_contact'),
  }
}

export type ContactReading = {
  input: ContactInput
  problems: Partial<Record<ProfileFieldName, string>>
}

export function readContact(before: ContactDraft, draft: ContactDraft, today: string): ContactReading {
  const input: ContactInput = {}
  const problems: ContactReading['problems'] = {}
  for (const field of profileFieldNames) {
    const value = draft[field].trim()
    if (value === before[field].trim()) continue
    if (value ? contactRules[field](value, today) : mayBeEmpty(field)) input[field] = value || null
    else problems[field] = text.errors[field]
  }
  return { input, problems }
}

function AddressField({
  value,
  error,
  onChange,
}: {
  value: string
  error?: string
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ label: labels.address, hint: text.addressHint, error })
  const ref = useAutoGrow(value)
  return (
    <div className="pp-field">
      <FieldLabel ids={ids} label={labels.address} />
      <Textarea
        ref={ref}
        id={ids.controlId}
        className="pp-address"
        rows={2}
        maxLength={300}
        value={value}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes ids={ids} hint={text.addressHint} error={error} />
    </div>
  )
}

export function ContactForm({
  fields,
  save,
  onClose,
  today = localToday(),
}: {
  fields: Personal['fields']
  save: (input: ContactInput) => Promise<void>
  onClose: () => void
  today?: string
}) {
  const [before] = useState(() => contactDraft(fields))
  const [draft, setDraft] = useState(before)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<ContactDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const reading = readContact(before, draft, today)
  const problems = checked ? reading.problems : {}
  const submit = async () => {
    setChecked(true)
    if (Object.keys(reading.problems).length > 0) return
    if (Object.keys(reading.input).length === 0) {
      onClose()
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await save(reading.input)
      onClose()
    } catch {
      setProblem(messages.failed)
      setBusy(false)
    }
  }
  return (
    <FormShell busy={busy} problem={problem} submit={text.save} onSubmit={submit} onCancel={onClose}>
      <div className="pp-field-pair">
        <TextField
          label={labels.phone}
          inputMode="tel"
          maxLength={40}
          value={draft.phone}
          error={problems.phone}
          onChange={(phone) => set({ phone })}
        />
        <DatePicker
          label={labels.birth_date}
          value={draft.birth_date || null}
          max={today}
          error={problems.birth_date}
          onChange={(birthDate) => set({ birth_date: birthDate ?? '' })}
        />
      </div>
      <AddressField value={draft.address} error={problems.address} onChange={(address) => set({ address })} />
      <TextField
        label={labels.emergency_contact}
        hint={text.emergencyHint}
        maxLength={200}
        value={draft.emergency_contact}
        error={problems.emergency_contact}
        onChange={(contact) => set({ emergency_contact: contact })}
      />
    </FormShell>
  )
}
