import { type FormEvent, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { HelpTip } from '../../ui/help-tip.js'
import { newRow, type QuestionRow, QuestionRows } from '../learning/question-rows.js'
import { type ExtraQuestions, loadExtraQuestions, saveExtraQuestions } from './probation-api.js'
import { probationMessages } from './probation-messages.js'

const t = probationMessages.extra
const maxQuestions = 10
const groups = ['person', 'leader'] as const
type Group = (typeof groups)[number]

const rowsOf = (texts: readonly string[]) => texts.map((text) => newRow('text', text))
const tooShort = (rows: readonly QuestionRow[]) => rows.some((row) => row.text.trim().length < 3)

export function ExtraQuestionsForm({
  questions,
  save,
  onClose,
}: {
  questions: ExtraQuestions
  save: (questions: ExtraQuestions) => Promise<void>
  onClose: () => void
}) {
  const [rows, setRows] = useState(() => ({
    person: rowsOf(questions.person),
    leader: rowsOf(questions.leader),
  }))
  const [checked, setChecked] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const busy = state === 'busy'
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (busy || groups.some((group) => tooShort(rows[group]))) return
    setState('busy')
    const textsOf = (group: Group) => rows[group].map((row) => row.text.trim())
    try {
      await save({ person: textsOf('person'), leader: textsOf('leader') })
      onClose()
    } catch {
      setState('failed')
    }
  }
  return (
    <form className="pb-extra-form" noValidate onSubmit={(event) => void submit(event)}>
      {groups.map((group) => (
        <QuestionRows
          key={group}
          legend={t.groups[group]}
          rows={rows[group]}
          max={maxQuestions}
          error={checked && tooShort(rows[group]) ? t.problem : undefined}
          onChange={(next) => setRows((current) => ({ ...current, [group]: next }))}
        />
      ))}
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      <div className="pb-extra-actions">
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

export function ExtraQuestionsView({ questions, onEdit }: { questions: ExtraQuestions; onEdit: () => void }) {
  const total = questions.person.length + questions.leader.length
  return (
    <section className="pb-candidates" aria-labelledby="pb-extra-title">
      <h2 className="pb-section-h" id="pb-extra-title">
        {t.title}
        {total > 0 ? <span className="pb-section-count">{plural(total, t.count)}</span> : null}
        <HelpTip label={t.title} text={t.help} />
      </h2>
      <div className="pb-extra">
        {total === 0 ? (
          <p className="pb-extra-none">{t.empty}</p>
        ) : (
          groups.map((group) => (
            <div key={group}>
              <h3 className="pb-extra-group">{t.groups[group]}</h3>
              {questions[group].length === 0 ? (
                <p className="pb-extra-none">{t.none}</p>
              ) : (
                <ol className="pb-extra-list">
                  {questions[group].map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ol>
              )}
            </div>
          ))
        )}
        <Button size="sm" onClick={onEdit}>
          {t.edit}
        </Button>
      </div>
    </section>
  )
}

export function ExtraQuestionsPanel() {
  const resource = useResource(loadExtraQuestions)
  const [saved, setSaved] = useState<ExtraQuestions | null>(null)
  const [editing, setEditing] = useState(false)
  if (resource.status !== 'ready') return null
  const questions = saved ?? resource.data
  return (
    <>
      <ExtraQuestionsView questions={questions} onEdit={() => setEditing(true)} />
      <Dialog open={editing} onClose={() => setEditing(false)} title={t.title} className="pb-extra-dialog">
        {editing ? (
          <ExtraQuestionsForm
            questions={questions}
            save={async (next) => setSaved(await saveExtraQuestions(next))}
            onClose={() => setEditing(false)}
          />
        ) : null}
      </Dialog>
    </>
  )
}
