import { useState } from 'react'
import {
  type EducationEntry,
  type EducationInput,
  educationLevels,
  educationStatuses,
  needsCourse,
} from '../../../../src/profile/education.js'
import { interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Select } from '../../ui/select.js'
import { FormShell } from './form-shell.js'
import { messages as peopleMessages } from './messages.js'
import { codeOf, removeEducation, saveEducation } from './records-api.js'
import { messages } from './records-messages.js'
import { RemoveButton } from './remove-button.js'
import { TextField } from './text-field.js'

const text = messages.education

export function educationTitle(entry: Pick<EducationInput, 'level' | 'course'>): string {
  const level = text.levels[entry.level]
  if (!entry.course) return level
  return entry.level === 'course' ? entry.course : interpolate(text.levelOf, { level, course: entry.course })
}

export function educationWhen(entry: Pick<EducationInput, 'status' | 'endYear'>): string {
  return entry.endYear === null
    ? text.statuses[entry.status]
    : interpolate(text.when[entry.status], { year: String(entry.endYear) })
}

type Draft = {
  level: EducationInput['level'] | null
  course: string
  institution: string
  status: EducationInput['status']
  endYear: string
}

export const emptyDraft: Draft = {
  level: null,
  course: '',
  institution: '',
  status: 'completed',
  endYear: '',
}

const draftOf = (entry: EducationEntry): Draft => ({
  level: entry.level,
  course: entry.course ?? '',
  institution: entry.institution ?? '',
  status: entry.status,
  endYear: entry.endYear === null ? '' : String(entry.endYear),
})

type Problems = Partial<Record<'level' | 'course' | 'endYear', string>>

export function readDraft(draft: Draft): { input: EducationInput } | { problems: Problems } {
  const problems: Problems = {}
  const course = draft.level && needsCourse(draft.level) ? draft.course.trim() : ''
  if (!draft.level) problems.level = text.errors.level
  if (draft.level && needsCourse(draft.level) && course.length < 2) problems.course = text.errors.course
  const year = draft.endYear.trim()
  const endYear = year ? Number(year) : null
  if (year && !(/^\d{4}$/.test(year) && Number(year) >= 1940 && Number(year) <= 2100))
    problems.endYear = text.errors.endYear
  if (!draft.level || Object.keys(problems).length > 0) return { problems }
  const institution = draft.institution.trim()
  return {
    input: {
      level: draft.level,
      course: course || null,
      institution: institution.length < 2 ? null : institution,
      status: draft.status,
      endYear,
    },
  }
}

const yearLabels = {
  completed: text.endYear,
  in_progress: text.endYearPlanned,
  interrupted: text.endYearLeft,
}

export function EducationForm({
  entry,
  save,
  onClose,
}: {
  entry: EducationEntry | null
  save: (input: EducationInput) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(entry ? draftOf(entry) : emptyDraft)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const reading = readDraft(draft)
  const problems = checked && 'problems' in reading ? reading.problems : {}
  const submit = async () => {
    setChecked(true)
    if ('problems' in reading) return
    setBusy(true)
    setProblem(null)
    try {
      await save(reading.input)
      onClose()
    } catch (error) {
      setProblem(codeOf(error) === 'too_many' ? text.errors.too_many : messages.failed)
      setBusy(false)
    }
  }
  return (
    <FormShell busy={busy} problem={problem} submit={text.save} onSubmit={submit} onCancel={onClose}>
      <Select
        label={text.level}
        placeholder={text.levelPlaceholder}
        value={draft.level}
        error={problems.level}
        options={educationLevels.map((level) => ({ value: level, label: text.levels[level] }))}
        onChange={(level) => set({ level })}
      />
      {draft.level && needsCourse(draft.level) ? (
        <TextField
          label={text.course}
          maxLength={160}
          value={draft.course}
          error={problems.course}
          onChange={(course) => set({ course })}
        />
      ) : null}
      <TextField
        label={text.institution}
        hint={text.institutionHint}
        maxLength={160}
        value={draft.institution}
        onChange={(institution) => set({ institution })}
      />
      <Select
        label={text.status}
        value={draft.status}
        options={educationStatuses.map((status) => ({ value: status, label: text.statuses[status] }))}
        onChange={(status) => set({ status })}
      />
      <TextField
        label={yearLabels[draft.status]}
        hint={text.endYearHint}
        inputMode="numeric"
        maxLength={4}
        value={draft.endYear}
        error={problems.endYear}
        onChange={(endYear) => set({ endYear })}
      />
    </FormShell>
  )
}

export function EducationSection({
  personId,
  session,
  entries,
  canEdit,
}: {
  personId: string
  session: Session
  entries: readonly EducationEntry[]
  canEdit: boolean
}) {
  const [editing, setEditing] = useState<EducationEntry | 'new' | null>(null)
  const entry = editing === 'new' ? null : editing
  const close = () => setEditing(null)
  return (
    <section className="pp-section" aria-labelledby="pp-education">
      <div className="pp-h-row">
        <h2 className="pp-h" id="pp-education">
          {text.title}
          <HelpTip label={peopleMessages.person.whoSees} text={text.whoSees} />
        </h2>
        {canEdit ? (
          <Button size="sm" onClick={() => setEditing('new')}>
            {text.add}
          </Button>
        ) : null}
      </div>
      {entries.length === 0 ? (
        <p className="pp-note">{text.empty}</p>
      ) : (
        <ul className="pp-records">
          {entries.map((item) => {
            const name = educationTitle(item)
            return (
              <li key={item.id}>
                <span className="pp-when">{educationWhen(item)}</span>
                <span className="pp-record-text">
                  <b>{name}</b>
                  {item.institution ? <small>{item.institution}</small> : null}
                </span>
                {canEdit ? (
                  <span className="pp-record-actions">
                    <Button
                      size="sm"
                      variant="tertiary"
                      aria-label={interpolate(text.editLabel, { name })}
                      onClick={() => setEditing(item)}
                    >
                      {text.edit}
                    </Button>
                    <RemoveButton
                      label={interpolate(text.removeLabel, { name })}
                      title={text.confirmRemove.title}
                      text={text.confirmRemove.text}
                      onRemove={() => removeEducation(personId, session, item.id)}
                    />
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      <Dialog
        open={editing !== null}
        onClose={close}
        title={entry ? text.editTitle : text.addTitle}
        className="pp-dialog"
      >
        {editing === null ? null : (
          <EducationForm
            entry={entry}
            save={(input) => saveEducation(personId, session, input, entry?.id)}
            onClose={close}
          />
        )}
      </Dialog>
    </section>
  )
}
