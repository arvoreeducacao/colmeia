import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import {
  type LinkContract,
  type LinkPlace,
  linkContracts,
  linkPlaces,
  type QuickLink,
  type QuickLinkInput,
  quickLinkInputSchema,
} from './api.js'
import { quickLinksMessages } from './messages.js'

const t = quickLinksMessages.form

export type LinkDraft = {
  place: LinkPlace
  title: string
  note: string
  url: string
  contracts: LinkContract[]
}

export const draftOf = (link: QuickLink | null): LinkDraft =>
  link
    ? {
        place: link.place,
        title: link.title,
        note: link.note,
        url: link.url,
        contracts: [...link.contracts],
      }
    : { place: 'benefits', title: '', note: '', url: '', contracts: [] }

export function readDraft(
  draft: LinkDraft,
): { input: QuickLinkInput } | { problems: { title?: string; url?: string } } {
  const parsed = quickLinkInputSchema.safeParse({ ...draft, url: draft.url.trim() })
  if (parsed.success) return { input: parsed.data }
  const wrong = new Set(parsed.error.issues.map((issue) => issue.path[0]))
  return {
    problems: {
      ...(wrong.has('title') ? { title: t.errors.title } : {}),
      ...(wrong.has('url') ? { url: t.errors.url } : {}),
    },
  }
}

function TextField({
  label,
  hint,
  error,
  value,
  maxLength,
  type,
  onChange,
}: {
  label: string
  hint?: string
  error?: string
  value: string
  maxLength: number
  type?: 'url'
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ label, hint, error })
  return (
    <div className="ql-field">
      <FieldLabel ids={ids} label={label} />
      <Input
        id={ids.controlId}
        type={type}
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

export function LinkForm({
  link,
  save,
  remove,
  onClose,
}: {
  link: QuickLink | null
  save: (input: QuickLinkInput) => Promise<void>
  remove: () => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState(() => draftOf(link))
  const [checked, setChecked] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [asking, setAsking] = useState(false)
  const [notRemoved, setNotRemoved] = useState(false)
  const whoId = useId()
  const reading = readDraft(draft)
  const problems = checked && 'problems' in reading ? reading.problems : {}
  const busy = state === 'busy'
  const set = (patch: Partial<LinkDraft>) => setDraft((current) => ({ ...current, ...patch }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (busy || 'problems' in reading) return
    setState('busy')
    try {
      await save(reading.input)
      onClose()
    } catch {
      setState('failed')
    }
  }

  const confirmRemoval = async () => {
    setState('busy')
    setNotRemoved(false)
    try {
      await remove()
      onClose()
    } catch {
      setNotRemoved(true)
      setState('idle')
    }
  }

  return (
    <form className="ql-form" noValidate onSubmit={(event) => void submit(event)}>
      <RadioGroup
        label={t.place}
        look="pill"
        name="place"
        value={draft.place}
        onChange={(place) => set({ place })}
        options={linkPlaces.map((place) => ({ value: place, label: t.places[place] }))}
      />
      <TextField
        label={t.name}
        maxLength={80}
        value={draft.title}
        error={problems.title}
        onChange={(title) => set({ title })}
      />
      <TextField label={t.note} maxLength={140} value={draft.note} onChange={(note) => set({ note })} />
      <TextField
        label={t.url}
        type="url"
        hint={t.urlHint}
        maxLength={1000}
        value={draft.url}
        error={problems.url}
        onChange={(url) => set({ url })}
      />
      <fieldset className="ql-who" aria-describedby={whoId}>
        <legend className="e-label">{t.who}</legend>
        <div className="ql-checks">
          {linkContracts.map((contract) => (
            <Checkbox
              key={contract}
              checked={draft.contracts.includes(contract)}
              onChange={(on) =>
                set({
                  contracts: linkContracts.filter((item) =>
                    item === contract ? on : draft.contracts.includes(item),
                  ),
                })
              }
            >
              {quickLinksMessages.contracts[contract]}
            </Checkbox>
          ))}
        </div>
        <span className="e-field-hint" id={whoId}>
          {t.whoHint}
        </span>
      </fieldset>
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
      <div className="ql-actions">
        {link ? (
          <ConfirmPopover
            open={asking}
            onOpenChange={setAsking}
            trigger={
              <Button variant="quiet" className="ql-remove" disabled={busy}>
                {t.remove}
              </Button>
            }
            title={t.removeTitle}
            text={t.removeText}
            confirmLabel={t.remove}
            cancelLabel={t.cancel}
            tone="danger"
            busy={busy}
            error={notRemoved ? t.failed : null}
            onConfirm={() => void confirmRemoval()}
          />
        ) : null}
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </Button>
      </div>
    </form>
  )
}
