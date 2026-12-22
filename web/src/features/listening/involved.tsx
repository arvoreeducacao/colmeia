import { WarningCircle, X } from '@phosphor-icons/react'
import { useEffect, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Select } from '../../ui/select.js'
import {
  addInvolved,
  ListeningRequestError,
  loadPeopleChoices,
  type PersonBrief,
  removeInvolved,
} from './api.js'
import { listeningMessages } from './messages.js'

const t = listeningMessages.involved

type InvolvedProblem = 'add' | 'remove' | 'forbidden' | null

export function InvolvedBox({ reportId, initial }: { reportId: string; initial: readonly PersonBrief[] }) {
  const titleId = useId()
  const pickerId = useId()
  const [involved, setInvolved] = useState<readonly PersonBrief[]>(initial)
  const [choices, setChoices] = useState<readonly PersonBrief[]>([])
  const [problem, setProblem] = useState<InvolvedProblem>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadPeopleChoices(controller.signal).then(setChoices, () => undefined)
    return () => controller.abort()
  }, [])
  const fail = (error: unknown, fallback: Exclude<InvolvedProblem, null | 'forbidden'>) =>
    setProblem(error instanceof ListeningRequestError && error.status === 403 ? 'forbidden' : fallback)
  const add = async (personId: string) => {
    setProblem(null)
    try {
      setInvolved((await addInvolved(reportId, personId)).involved)
    } catch (error) {
      fail(error, 'add')
    }
  }
  const remove = async (personId: string) => {
    setProblem(null)
    try {
      setInvolved((await removeInvolved(reportId, personId)).involved)
    } catch (error) {
      fail(error, 'remove')
    }
  }
  const taken = new Set(involved.map((person) => person.id))
  const options = choices
    .filter((person) => !taken.has(person.id))
    .map((person) => ({ value: person.id, label: person.name }))
  const message =
    problem === 'add'
      ? t.addFailed
      : problem === 'remove'
        ? t.removeFailed
        : problem === 'forbidden'
          ? t.forbidden
          : null
  return (
    <section className="e-card ls-card ls-side-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="ls-side-title">
        {t.title}
        <HelpTip label={t.title} text={t.help} align="end" />
      </h2>
      {involved.length === 0 ? (
        <p className="ls-side-hint">{t.none}</p>
      ) : (
        <ul className="ls-involved" aria-label={t.list}>
          {involved.map((person) => (
            <li key={person.id}>
              <b>{person.name}</b>
              <button
                type="button"
                className="ls-involved-remove"
                aria-label={interpolate(t.remove, { name: person.name })}
                onClick={() => void remove(person.id)}
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select
        id={pickerId}
        className="ls-involved-select"
        label={t.addLabel}
        hideLabel
        placeholder={t.addPlaceholder}
        options={options}
        value={null}
        searchable
        size="sm"
        onChange={(personId) => void add(personId)}
      />
      {message ? (
        <p className="ls-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {message}
        </p>
      ) : null}
    </section>
  )
}
