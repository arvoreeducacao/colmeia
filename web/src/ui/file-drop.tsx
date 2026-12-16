import { UploadSimple } from '@phosphor-icons/react'
import { type ChangeEvent, type DragEvent, type ReactNode, useRef, useState } from 'react'
import { Button } from './button.js'
import { FieldNotes, useFieldIds } from './field.js'
import { messages } from './messages.js'

export function acceptsFile(file: { name: string; type: string }, accept: string): boolean {
  const rules = accept
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean)
  if (rules.length === 0) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return rules.some((rule) => (rule.startsWith('.') ? name.endsWith(rule) : rule === type))
}

export function FileDrop({
  label,
  prompt = messages.fileDrop.prompt,
  hint,
  error,
  accept,
  disabled,
  onFile,
}: {
  label: string
  prompt?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  accept: string
  disabled?: boolean
  onFile: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [refused, setRefused] = useState(false)
  const ids = useFieldIds({ hint, error: error ?? (refused ? messages.fileDrop.wrongType : undefined) })

  const take = (file: File | undefined) => {
    if (!file || disabled) return
    const fits = acceptsFile(file, accept)
    setRefused(!fits)
    if (fits) onFile(file)
  }

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    take(event.target.files?.[0])
    event.target.value = ''
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled) return
    event.preventDefault()
    setOver(true)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setOver(false)
    take(event.dataTransfer.files[0])
  }

  const className = ['e-drop', over ? 'over' : '', disabled ? 'off' : ''].filter(Boolean).join(' ')
  return (
    <fieldset
      className={className}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <legend className="e-visually-hidden">{prompt}</legend>
      <UploadSimple className="e-drop-icon" aria-hidden="true" />
      <p className="e-drop-prompt" aria-hidden="true">
        {prompt}
      </p>
      <Button
        id={ids.controlId}
        disabled={disabled}
        aria-describedby={ids.describedBy}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <input
        ref={input}
        className="e-drop-input"
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        onChange={onChange}
      />
      <FieldNotes
        ids={ids}
        hint={hint}
        error={error ?? (refused ? messages.fileDrop.wrongType : undefined)}
      />
    </fieldset>
  )
}
