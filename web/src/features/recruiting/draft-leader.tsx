import { useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Select } from '../../ui/select.js'
import type { Leader } from './api/client.js'
import type { PersonRef } from './api/schemas.js'
import { formatClock } from './format.js'
import { messages } from './messages.js'

const text = messages.opening.brief.leader

export type LeaderHandlers = {
  current: PersonRef
  load: () => Promise<Leader[]>
  change: (managerId: string) => Promise<void>
}

type Mode = 'idle' | 'loading' | 'choosing' | 'saving'

export function leaderOption(leader: Leader): string {
  return leader.teams.length > 0
    ? interpolate(text.option, { name: leader.name, teams: leader.teams.join(', ') })
    : leader.name
}

export function DraftLeader({
  handlers,
  now = () => new Date(),
}: {
  handlers: LeaderHandlers
  now?: () => Date
}) {
  const labelId = useId()
  const [mode, setMode] = useState<Mode>('idle')
  const [leaders, setLeaders] = useState<Leader[]>([])
  const [chosen, setChosen] = useState<string>(handlers.current.id)
  const [failure, setFailure] = useState<'load' | 'save' | null>(null)
  const [changed, setChanged] = useState<{ time: string; name: string } | null>(null)

  const open = () => {
    setMode('loading')
    setFailure(null)
    setChanged(null)
    handlers.load().then(
      (list) => {
        setLeaders(list)
        setChosen(handlers.current.id)
        setMode('choosing')
      },
      () => {
        setFailure('load')
        setMode('idle')
      },
    )
  }

  const save = () => {
    const leader = leaders.find((item) => item.id === chosen)
    if (!leader || leader.id === handlers.current.id) {
      setMode('idle')
      return
    }
    setMode('saving')
    setFailure(null)
    handlers.change(leader.id).then(
      () => {
        setChanged({ time: formatClock(now()), name: leader.name })
        setMode('idle')
      },
      () => {
        setFailure('save')
        setMode('choosing')
      },
    )
  }

  if (mode === 'choosing' || mode === 'saving') {
    const options = leaders.some((leader) => leader.id === handlers.current.id)
      ? leaders
      : [{ ...handlers.current, teams: [] }, ...leaders]
    return (
      <div className="rc-decision-leader is-choosing">
        <Select
          size="sm"
          searchable
          label={text.choose}
          options={options.map((leader) => ({ value: leader.id, label: leaderOption(leader) }))}
          value={chosen}
          onChange={setChosen}
          disabled={mode === 'saving'}
        />
        <div className="rc-decision-leader-actions">
          <Button size="sm" onClick={save} disabled={mode === 'saving'}>
            {mode === 'saving' ? text.saving : text.save}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setMode('idle')} disabled={mode === 'saving'}>
            {text.cancel}
          </Button>
        </div>
        {failure === 'save' ? (
          <p className="rc-decision-leader-error" role="alert">
            {text.saveFailed}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="rc-decision-leader">
      <p className="rc-decision-leader-line">
        <span id={labelId} className="e-muted">
          {text.label}
        </span>
        <Avatar name={handlers.current.name} personId={handlers.current.id} size="sm" />
        <b aria-describedby={labelId}>{handlers.current.name}</b>
        <button
          type="button"
          className="rc-decision-leader-change"
          onClick={open}
          disabled={mode === 'loading'}
        >
          {mode === 'loading' ? text.loading : text.change}
        </button>
      </p>
      {failure === 'load' ? (
        <p className="rc-decision-leader-error" role="alert">
          {text.loadFailed}
        </p>
      ) : null}
      {changed ? (
        <p className="rc-decision-leader-done e-fresh" role="status">
          {interpolate(text.changed, changed)}
        </p>
      ) : null}
    </div>
  )
}
