import { WarningCircle } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import {
  type Declaration,
  disabilityAnswers,
  emptyDeclaration,
  genderIdentities,
  isEmptyDeclaration,
  raceColors,
} from '../../../../src/profile/declaration.js'
import { useResource } from '../../api/use-resource.js'
import type { Session } from '../../session/session.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Select } from '../../ui/select.js'
import { Part } from './leader-view.js'
import { loadDeclaration, saveDeclaration } from './records-api.js'
import { messages } from './records-messages.js'

const text = messages.declaration

const sameAnswers = (a: Declaration, b: Declaration) =>
  a.raceColor === b.raceColor && a.genderIdentity === b.genderIdentity && a.disability === b.disability

export function DeclarationForm({
  answers,
  save,
}: {
  answers: Declaration
  save: (answers: Declaration) => Promise<void>
}) {
  const [stored, setStored] = useState(answers)
  const [draft, setDraft] = useState(answers)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const set = (patch: Partial<Declaration>) => {
    setNotice(null)
    setDraft((current) => ({ ...current, ...patch }))
  }
  const store = async (next: Declaration, done: string) => {
    setBusy(true)
    setFailed(false)
    setNotice(null)
    try {
      await save(next)
      setStored(next)
      setDraft(next)
      setNotice(done)
      setAsking(false)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  return (
    <form
      className="pp-declaration"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void store(draft, text.saved)
      }}
    >
      <p className="pp-note">{text.lead}</p>
      <div className="pp-declaration-fields">
        <Select
          label={text.raceColor}
          placeholder={text.placeholder}
          value={draft.raceColor}
          options={raceColors.map((value) => ({ value, label: text.raceColors[value] }))}
          onChange={(raceColor) => set({ raceColor })}
        />
        <Select
          label={text.genderIdentity}
          placeholder={text.placeholder}
          value={draft.genderIdentity}
          options={genderIdentities.map((value) => ({ value, label: text.genderIdentities[value] }))}
          onChange={(genderIdentity) => set({ genderIdentity })}
        />
        <Select
          label={text.disability}
          placeholder={text.placeholder}
          value={draft.disability}
          options={disabilityAnswers.map((value) => ({ value, label: text.disabilityAnswers[value] }))}
          onChange={(disability) => set({ disability })}
        />
      </div>
      <div className="pp-declaration-actions">
        <Button type="submit" variant="primary" disabled={busy || sameAnswers(draft, stored)}>
          {text.save}
        </Button>
        {isEmptyDeclaration(stored) ? null : (
          <ConfirmPopover
            open={asking}
            onOpenChange={setAsking}
            trigger={<Button disabled={busy}>{text.erase}</Button>}
            title={text.confirmErase.title}
            text={text.confirmErase.text}
            confirmLabel={text.confirmErase.confirm}
            cancelLabel={messages.cancel}
            tone="danger"
            busy={busy}
            error={failed ? messages.failed : null}
            onConfirm={() => void store(emptyDeclaration, text.erased)}
          />
        )}
        {notice ? (
          <span className="pp-note" role="status">
            {notice}
          </span>
        ) : null}
      </div>
      {failed && !asking ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {messages.failed}
        </p>
      ) : null}
    </form>
  )
}

export function DeclarationSection({ personId, session }: { personId: string; session: Session }) {
  const load = useCallback(
    (signal: AbortSignal) => loadDeclaration(personId, session)(signal),
    [personId, session],
  )
  const resource = useResource(load)
  return (
    <Part id="declaration" copy={text} resource={resource} shape="list" rows={2}>
      {(answers) => (
        <DeclarationForm answers={answers} save={(next) => saveDeclaration(personId, session, next)} />
      )}
    </Part>
  )
}
