import { useState } from 'react'
import { Button } from '../../ui/button.js'
import { Select } from '../../ui/select.js'
import { leaderOption } from '../recruiting/draft-leader.js'
import { fillGap } from './api.js'
import { type Directory, nameOf } from './directory.js'
import { messages } from './messages.js'
import type { RecordGap } from './view.js'

const text = messages.step.gap

export function GapFill({
  requestId,
  gap,
  directory,
  onChanged,
  lead = false,
}: {
  requestId: string
  gap: RecordGap
  directory: Directory
  onChanged: () => void
  lead?: boolean
}) {
  const [value, setValue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const options =
    gap === 'leader'
      ? directory.people.map((person) => ({
          value: person.id,
          label: leaderOption({
            id: person.id,
            name: person.name,
            teams: [nameOf(directory.teams, person.teamId ?? null)].filter((team): team is string =>
              Boolean(team),
            ),
          }),
        }))
      : directory.positions.map((position) => ({ value: position.id, label: position.title }))
  const save = async () => {
    if (!value) {
      setFailed(text.pick)
      return
    }
    setBusy(true)
    setFailed(null)
    try {
      await fillGap(requestId, gap === 'leader' ? { leaderId: value } : { positionId: value })
      onChanged()
    } catch {
      setFailed(text.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="adm-gap">
      <Select
        searchable
        label={text[gap]}
        placeholder={text.choose}
        options={options}
        value={value}
        onChange={(next) => setValue(next)}
      />
      <Button size="sm" variant={lead ? 'primary' : 'default'} disabled={busy} onClick={() => void save()}>
        {busy ? text.saving : text.save}
      </Button>
      {failed ? (
        <p className="adm-error" role="alert">
          {failed}
        </p>
      ) : null}
    </div>
  )
}
