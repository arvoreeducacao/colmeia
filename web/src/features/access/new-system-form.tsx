import { useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { type AccessBoard, saveSystem } from './api.js'
import { iconFor, systemIdFor } from './board-view.js'
import { messages } from './messages.js'

const text = messages.systems.create

type Problem = 'exists' | 'failed' | null

export function NewSystemForm({ board, onSaved }: { board: AccessBoard; onSaved: () => void }) {
  const inputId = useId()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem>(null)
  const submit = async () => {
    const trimmed = name.trim()
    const id = systemIdFor(trimmed)
    if (!id) return
    if (board.systems.some((system) => system.id === id)) {
      setProblem('exists')
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await saveSystem({ id, name: trimmed, icon: iconFor(trimmed) })
      setName('')
      onSaved()
    } catch {
      setProblem('failed')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-new-system"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <label htmlFor={inputId} className="e-visually-hidden">
        {text.label}
      </label>
      <Input
        id={inputId}
        type="text"
        maxLength={60}
        required
        value={name}
        placeholder={text.placeholder}
        aria-describedby={problem ? `${inputId}-problem` : undefined}
        onChange={(event) => {
          setName(event.target.value)
          setProblem(null)
        }}
      />
      <Button type="submit" disabled={busy || !systemIdFor(name)}>
        {busy ? text.busy : text.button}
      </Button>
      {problem ? (
        <p className="ac-error" role="alert" id={`${inputId}-problem`}>
          {text[problem]}
        </p>
      ) : null}
    </form>
  )
}
