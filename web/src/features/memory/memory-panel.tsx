import { Trash, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { tenure } from '../people/format.js'
import {
  addNote,
  type Memory,
  type MemoryNote,
  MemoryWriteError,
  type MomentFact,
  type NoteKind,
  noteKinds,
  removeNote,
  restoreNote,
} from './api.js'
import { messages } from './messages.js'

type Side = 'team' | 'self'

const months = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

export function dayAndMonth(date: string): string {
  const [, month = '1', day = '1'] = date.slice(0, 10).split('-')
  const number = Number(day)
  return `${number === 1 ? '1º' : number} de ${months[Number(month) - 1] ?? ''}`
}

const shortDate = (iso: string) => {
  const [, month = '1', day = '1'] = iso.slice(0, 10).split('-')
  return `${Number(day)} de ${(months[Number(month) - 1] ?? '').slice(0, 3)}`
}

export function momentText(fact: MomentFact, today: string): string {
  const text = messages.moment
  if (fact.kind === 'tenure') return interpolate(text.tenure, { tenure: tenure(fact.since, today) })
  if (fact.kind === 'first_month') return interpolate(text.first_month, { date: dayAndMonth(fact.since) })
  if (fact.kind === 'probation') return interpolate(text.probation, { date: dayAndMonth(fact.until) })
  return interpolate(text[fact.kind], { date: dayAndMonth(fact.on) })
}

export function noteSource(note: MemoryNote, side: Side): string {
  const date = shortDate(note.createdAt)
  if (note.source === 'people_team' && side === 'team')
    return interpolate(messages.from.people_team.team, { name: note.author?.name ?? messages.someone, date })
  return interpolate(messages.from[note.source][side], { date })
}

const groupKinds: readonly NoteKind[] = ['preference', 'profile', 'history']

export function MemoryPanel({ memory, today }: { memory: Memory; today: string }) {
  const side: Side = memory.self ? 'self' : 'team'
  const [notes, setNotes] = useState(memory.notes)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const [problem, setProblem] = useState<string | null>(null)
  const personId = memory.person.id
  const momentNotes = notes.filter((note) => note.kind === 'moment')
  const groups = groupKinds
    .map((kind) => ({ kind, items: notes.filter((note) => note.kind === kind) }))
    .filter((group) => group.items.length > 0)

  const remove = (note: MemoryNote) => {
    setProblem(null)
    removeNote(personId, note.id).then(
      () => setRemoved(new Set([...removed, note.id])),
      () => setProblem(messages.errors.remove),
    )
  }
  const undo = (note: MemoryNote) => {
    setProblem(null)
    restoreNote(personId, note.id).then(
      (restored) => {
        setRemoved(new Set([...removed].filter((id) => id !== note.id)))
        setNotes(notes.map((item) => (item.id === note.id ? restored : item)))
      },
      () => setProblem(messages.errors.failed),
    )
  }

  const noteRow = (note: MemoryNote) =>
    removed.has(note.id) ? (
      <li key={note.id} className="mm-note is-removed">
        <p className="mm-removed" role="status">
          {messages.removed[side]}
          <Button size="sm" variant="tertiary" onClick={() => undo(note)}>
            {messages.undo}
          </Button>
        </p>
      </li>
    ) : (
      <li key={note.id} className="mm-note">
        <div className="mm-note-text">
          <p>{note.text}</p>
          <small>
            {note.source === 'agent' ? <AiMark className="mm-ai" /> : null}
            {noteSource(note, side)}
          </small>
        </div>
        <Button
          size="sm"
          variant="tertiary"
          aria-label={interpolate(messages.removeLabel[side], { text: note.text })}
          onClick={() => remove(note)}
        >
          <Trash aria-hidden="true" />
          {messages.remove[side]}
        </Button>
      </li>
    )

  return (
    <div className="mm">
      <div className="mm-box">
        {memory.moment.length > 0 || momentNotes.length > 0 ? (
          <section className="mm-group" aria-label={messages.groups.moment}>
            <h3>{messages.groups.moment}</h3>
            <ul>
              {memory.moment.map((fact) => (
                <li key={fact.kind} className="mm-note">
                  <div className="mm-note-text">
                    <p>{momentText(fact, today)}</p>
                    <small>{messages.from.record[side]}</small>
                  </div>
                </li>
              ))}
              {momentNotes.map(noteRow)}
            </ul>
          </section>
        ) : null}
        {groups.map((group) => (
          <section key={group.kind} className="mm-group" aria-label={messages.groups[group.kind]}>
            <h3>{messages.groups[group.kind]}</h3>
            <ul>{group.items.map(noteRow)}</ul>
          </section>
        ))}
        {groups.length === 0 ? <p className="mm-group mm-empty">{messages.empty[side]}</p> : null}
        <Composer
          personId={personId}
          side={side}
          name={memory.person.preferredName ?? memory.person.name.split(' ')[0] ?? memory.person.name}
          onAdded={(note) => setNotes([...notes, note])}
        />
      </div>
      {problem ? (
        <p className="mm-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
    </div>
  )
}

function Composer({
  personId,
  side,
  name,
  onAdded,
}: {
  personId: string
  side: Side
  name: string
  onAdded: (note: MemoryNote) => void
}) {
  const id = useId()
  const [kind, setKind] = useState<NoteKind>('preference')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const value = text.trim()
    if (busy) return
    if (value.length < 2) {
      setError(messages.errors.empty)
      return
    }
    setBusy(true)
    setError(null)
    addNote(personId, kind, value).then(
      (note) => {
        setBusy(false)
        setText('')
        onAdded(note)
      },
      (failure: unknown) => {
        setBusy(false)
        const code = failure instanceof MemoryWriteError ? failure.code : 'failed'
        setError(
          code === 'memory_refused' && side === 'team'
            ? messages.errors.memory_refused + messages.errors.refusedHint
            : messages.errors[code],
        )
      },
    )
  }
  return (
    <form className="mm-add" onSubmit={submit}>
      <Select
        aria-label={messages.kindLabel}
        options={noteKinds.map((value) => ({ value, label: messages.kinds[value] }))}
        value={kind}
        onChange={setKind}
        className="mm-kind"
      />
      <div className="mm-field">
        <label className="e-visually-hidden" htmlFor={id}>
          {messages.noteLabel}
        </label>
        <Input
          id={id}
          value={text}
          maxLength={280}
          placeholder={interpolate(messages.placeholder[side], { name })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setText(event.target.value)}
        />
        {error ? (
          <p className="mm-error" id={`${id}-error`}>
            <WarningCircle weight="fill" aria-hidden="true" />
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? messages.adding : messages.add}
      </Button>
    </form>
  )
}
