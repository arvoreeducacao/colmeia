import { useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { type AccessBoard, savePackage } from './api.js'
import { type PackageDraft, packageDraft, packageItems } from './board-view.js'
import { SystemIcon } from './icons.js'
import { messages } from './messages.js'

const text = messages.packages

export function PackageEditor({
  board,
  position,
  onSaved,
  onCancel,
}: {
  board: AccessBoard
  position: { id: string; title: string }
  onSaved: () => void
  onCancel: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<PackageDraft>(() => packageDraft(board, position.id))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (board.systems.length === 0) {
    return (
      <div className="ac-editor">
        <p className="e-muted">{text.noSystems}</p>
        <Button onClick={onCancel}>{text.cancel}</Button>
      </div>
    )
  }
  const change = (systemId: string, patch: Partial<PackageDraft[string]>) =>
    setDraft((current) => ({
      ...current,
      [systemId]: { checked: false, scope: '', ...current[systemId], ...patch },
    }))
  const save = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await savePackage(position.id, packageItems(board, draft))
      onSaved()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-editor"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <fieldset className="ac-editor-list">
        <legend className="ac-editor-h">{interpolate(text.editing, { position: position.title })}</legend>
        {board.systems.map((system) => {
          const entry = draft[system.id] ?? { checked: false, scope: '' }
          const checkId = `${id}-${system.id}`
          return (
            <div key={system.id} className={entry.checked ? 'ac-editor-row is-on' : 'ac-editor-row'}>
              <label className="ac-editor-check" htmlFor={checkId}>
                <input
                  id={checkId}
                  type="checkbox"
                  checked={entry.checked}
                  onChange={(event) => change(system.id, { checked: event.target.checked })}
                />
                <SystemIcon icon={system.icon} />
                {system.name}
              </label>
              {entry.checked ? (
                <input
                  className="ac-input"
                  type="text"
                  maxLength={80}
                  value={entry.scope}
                  aria-label={interpolate(text.scope, { system: system.name })}
                  placeholder={text.scopePlaceholder}
                  onChange={(event) => change(system.id, { scope: event.target.value })}
                />
              ) : null}
            </div>
          )
        })}
      </fieldset>
      {failed ? (
        <p className="ac-error" role="alert">
          {text.failed}
        </p>
      ) : null}
      <div className="ac-editor-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? text.saving : text.save}
        </Button>
        <Button type="button" onClick={onCancel} disabled={busy}>
          {text.cancel}
        </Button>
      </div>
    </form>
  )
}
