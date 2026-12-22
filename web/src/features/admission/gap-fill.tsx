import { useState } from 'react'
import { Button } from '../../ui/button.js'
import { Select } from '../../ui/select.js'
import { PositionField, pickProblem, SeniorityField, settlePick } from '../positions/pick-fields.js'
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
  const [seniorityId, setSeniorityId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const leaders = directory.people.map((person) => ({
    value: person.id,
    label: leaderOption({
      id: person.id,
      name: person.name,
      teams: [nameOf(directory.teams, person.teamId ?? null)].filter((team): team is string => Boolean(team)),
    }),
  }))
  const save = async () => {
    if (!value) {
      setFailed(text.pick)
      return
    }
    setBusy(true)
    setFailed(null)
    try {
      await fillGap(
        requestId,
        gap === 'leader'
          ? { leaderId: value }
          : {
              positionId: (await settlePick('position', value)) ?? value,
              seniorityId: await settlePick('seniority', seniorityId),
            },
      )
      onChanged()
    } catch (error) {
      setFailed(pickProblem(error, text.failed))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="adm-gap">
      {gap === 'leader' ? (
        <Select
          searchable
          label={text[gap]}
          placeholder={text.choose}
          options={leaders}
          value={value}
          onChange={(next) => setValue(next)}
        />
      ) : (
        <>
          <PositionField
            label={text[gap]}
            placeholder={text.choose}
            positions={directory.positions}
            value={value}
            onChange={setValue}
          />
          <SeniorityField
            placeholder={text.choose}
            hint=""
            label={text.seniority}
            seniorities={directory.seniorities}
            value={seniorityId}
            onChange={setSeniorityId}
          />
        </>
      )}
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
