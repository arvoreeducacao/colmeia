import { Plus, Trash } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { useSearchParams } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AiMark } from '../../ui/ai.js'
import { AiBuilding, type AiBuildingSection } from '../../ui/ai-building.js'
import { fitHeight, useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  draftRubricWithAi,
  loadRubric,
  publishRubric,
  type Rubric,
  type RubricDefinition,
  type RubricPartKey,
  SendError,
  saveRubricDraft,
} from './api.js'
import { messages } from './messages.js'
import { TopBar } from './parts.js'
import {
  addCriterion,
  changeCriterion,
  changeMinimum,
  partKeys,
  removeCriterion,
  rubricProblems,
  sameRubric,
  weightSum,
} from './rubric-edit.js'

const t = messages.rubric

type Section = RubricPartKey | 'minimum' | 'visibility'
const sections: readonly Section[] = [...partKeys, 'minimum', 'visibility']
const sectionOf = (value: string | null): Section =>
  sections.find((section) => section === value) ?? 'one_on_one'

const canEdit = (roles: readonly string[]) => roles.includes('people_team') || roles.includes('admin')

const dayOf = (value: string | null) => (value ? formatCalendarDate(value.slice(0, 10)) : '')

export function rubricStatus(rubric: Rubric, today: string): string {
  if (rubric.draft) return interpolate(t.draft, { version: rubric.draft.version })
  const latest = rubric.versions.find((version) => version.publishedAt)
  if (latest?.effectiveFrom && latest.effectiveFrom > today) {
    return interpolate(t.scheduled, { version: latest.version, date: dayOf(latest.effectiveFrom) })
  }
  if (rubric.current) {
    return interpolate(t.current, {
      version: rubric.current.version,
      date: dayOf(rubric.current.effectiveFrom ?? rubric.current.publishedAt),
    })
  }
  return t.none
}

const detailLimit = 200

const foldLines = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ')

function CriterionDetail({
  id,
  value,
  editable,
  onChange,
}: {
  id: string
  value: string
  editable: boolean
  onChange: (value: string) => void
}) {
  const grow = useAutoGrow(value)
  useEffect(() => {
    let alive = true
    document.fonts?.ready.then(() => {
      if (alive && grow.current) fitHeight(grow.current)
    })
    return () => {
      alive = false
    }
  }, [grow])
  return (
    <textarea
      ref={grow}
      id={id}
      className="ld-input ld-input-detail"
      rows={1}
      value={value}
      maxLength={detailLimit}
      readOnly={!editable}
      placeholder={t.detail}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault()
      }}
      onPaste={(event) => {
        const pasted = event.clipboardData.getData('text')
        if (!/[\r\n]/.test(pasted)) return
        event.preventDefault()
        const field = event.currentTarget
        const room = detailLimit - field.value.length + field.selectionEnd - field.selectionStart
        const folded = foldLines(pasted).slice(0, Math.max(0, room))
        field.setRangeText(folded, field.selectionStart, field.selectionEnd, 'end')
        onChange(field.value)
      }}
      onChange={(event) => {
        const next = event.target.value
        onChange(/[\r\n]/.test(next) ? foldLines(next).slice(0, detailLimit) : next)
      }}
    />
  )
}

function PartEditor({
  definition,
  part,
  editable,
  onChange,
}: {
  definition: RubricDefinition
  part: RubricPartKey
  editable: boolean
  onChange: (next: RubricDefinition) => void
}) {
  const id = useId()
  const { title, criteria } = definition.parts[part]
  const sum = weightSum(criteria)
  return (
    <section className="ld-rubric-part" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="ld-rubric-title">
        {title}
      </h2>
      <ol className="e-card ld-criteria-edit">
        {criteria.map((criterion, index) => (
          <li key={criterion.key}>
            <div className="ld-criterion-text">
              <label className="e-field" htmlFor={`${id}-${criterion.key}-name`}>
                <span className="e-visually-hidden">{t.name}</span>
                <input
                  id={`${id}-${criterion.key}-name`}
                  className="ld-input ld-input-name"
                  value={criterion.name}
                  maxLength={80}
                  readOnly={!editable}
                  aria-invalid={!criterion.name.trim()}
                  onChange={(event) =>
                    onChange(changeCriterion(definition, part, index, { name: event.target.value }))
                  }
                />
              </label>
              <label className="e-field" htmlFor={`${id}-${criterion.key}-detail`}>
                <span className="e-visually-hidden">{t.detail}</span>
                <CriterionDetail
                  id={`${id}-${criterion.key}-detail`}
                  value={criterion.detail}
                  editable={editable}
                  onChange={(detail) => onChange(changeCriterion(definition, part, index, { detail }))}
                />
              </label>
            </div>
            <label className="ld-weight" htmlFor={`${id}-${criterion.key}-weight`}>
              <span className="e-muted">{t.weight}</span>
              <span className="e-bar ld-weight-bar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, Math.max(0, criterion.weight || 0))}%` }} />
              </span>
              <input
                id={`${id}-${criterion.key}-weight`}
                className="ld-input ld-input-weight e-num"
                inputMode="numeric"
                value={Number.isFinite(criterion.weight) ? String(criterion.weight) : ''}
                readOnly={!editable}
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, '').slice(0, 3)
                  onChange(changeCriterion(definition, part, index, { weight: digits ? Number(digits) : 0 }))
                }}
              />
            </label>
            {editable && criteria.length > 1 ? (
              <Button
                size="sm"
                variant="quiet"
                aria-label={interpolate(t.remove, { name: criterion.name || t.name })}
                onClick={() => onChange(removeCriterion(definition, part, index))}
              >
                <Trash aria-hidden="true" />
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="ld-part-foot">
        {editable && criteria.length < 8 ? (
          <Button size="sm" variant="quiet" onClick={() => onChange(addCriterion(definition, part, t.add))}>
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
        ) : (
          <span />
        )}
        <span className={sum === 100 ? 'e-muted e-num' : 'ld-problem e-num'}>
          {sum === 100 ? t.weightsOk : interpolate(t.weights, { sum })}
        </span>
      </div>
    </section>
  )
}

function DaysInput({
  id,
  label,
  value,
  editable,
  onChange,
}: {
  id: string
  label: string
  value: number
  editable: boolean
  onChange: (days: number) => void
}) {
  return (
    <div className="e-card ld-minimum-row">
      <label htmlFor={id}>{label}</label>
      <span className="ld-days">
        <input
          id={id}
          className="ld-input ld-input-weight e-num"
          inputMode="numeric"
          value={value ? String(value) : ''}
          readOnly={!editable}
          aria-describedby={`${id}-hint`}
          aria-invalid={value < 7 || value > 90}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 2)
            onChange(digits ? Number(digits) : 0)
          }}
        />
        <span>{t.days}</span>
      </span>
      <span id={`${id}-hint`} className="e-visually-hidden">
        {t.daysRange}
      </span>
    </div>
  )
}

function Minimum({
  definition,
  editable,
  onChange,
}: {
  definition: RubricDefinition
  editable: boolean
  onChange: (next: RubricDefinition) => void
}) {
  const id = useId()
  return (
    <section className="ld-rubric-part" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="ld-rubric-title">
        {t.minimum}
      </h2>
      <DaysInput
        id={`${id}-every`}
        label={t.oneOnOneEvery}
        value={definition.minimum.oneOnOneEveryDays}
        editable={editable}
        onChange={(days) => onChange(changeMinimum(definition, { oneOnOneEveryDays: days }))}
      />
      <DaysInput
        id={`${id}-quiet`}
        label={t.noConversation}
        value={definition.minimum.noConversationDays}
        editable={editable}
        onChange={(days) => onChange(changeMinimum(definition, { noConversationDays: days }))}
      />
      <p className="e-muted">{t.daysRange}</p>
    </section>
  )
}

export function Visibility() {
  const w = t.who
  const rows = [
    { key: 'participants', score: w.yes, excerpt: w.yes, conversation: w.yes },
    { key: 'above', score: w.aggregate, excerpt: w.no, conversation: w.no },
    { key: 'people', score: w.aggregate, excerpt: w.no, conversation: w.no },
  ] as const
  return (
    <section className="ld-rubric-part" aria-labelledby="ld-who-title">
      <h2 id="ld-who-title" className="ld-rubric-title">
        {t.visibility}
      </h2>
      <table className="e-tbl ld-who">
        <caption className="e-visually-hidden">{w.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{w.columns.who}</th>
            <th scope="col">{w.columns.score}</th>
            <th scope="col">{w.columns.excerpt}</th>
            <th scope="col">{w.columns.conversation}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{w.rows[row.key]}</th>
              <td>{row.score}</td>
              <td>{row.excerpt}</td>
              <td>{row.conversation}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function rubricBlueprint(criteria: number): AiBuildingSection[] {
  return [
    { key: 'title', blocks: [{ kind: 'heading', width: 30 }] },
    ...Array.from({ length: Math.max(1, Math.min(criteria, 8)) }, (_, index) => ({
      key: `criterion-${String(index)}`,
      blocks: [{ kind: 'head', control: 240 }] as const,
    })),
  ]
}

function AiDraft({
  criteria,
  onBusy,
  onDone,
}: {
  criteria: number
  onBusy: (busy: boolean) => void
  onDone: (saved: boolean) => void
}) {
  const id = useId()
  const [material, setMaterial] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'short' | 'unavailable' | 'failed'>('idle')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (material.trim().length < 20) return setState('short')
    setState('busy')
    onBusy(true)
    try {
      await draftRubricWithAi(material.trim())
      onBusy(false)
      onDone(true)
    } catch (error) {
      onBusy(false)
      setState(error instanceof SendError && error.status === 503 ? 'unavailable' : 'failed')
    }
  }
  const problem =
    state === 'short'
      ? t.ai.short
      : state === 'unavailable'
        ? t.ai.unavailable
        : state === 'failed'
          ? t.failed
          : null
  if (state === 'busy') return <AiBuilding label={t.ai.working} sections={rubricBlueprint(criteria)} />
  return (
    <form
      className="e-card ld-note ld-ai-draft"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => void submit(event)}
    >
      <div>
        <h2 id={`${id}-title`} className="e-h2">
          {t.ai.title}
        </h2>
        <p className="e-muted ld-note-text">{t.ai.text}</p>
      </div>
      <label className="e-field" htmlFor={`${id}-material`}>
        <span className="e-label">{t.ai.material}</span>
        <Textarea
          id={`${id}-material`}
          rows={8}
          maxLength={60000}
          value={material}
          aria-invalid={state === 'short'}
          onChange={(event) => setMaterial(event.target.value)}
        />
      </label>
      {problem ? (
        <p className="ld-problem" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="ld-actions">
        <Button type="submit" variant="primary" size="sm">
          {t.ai.submit}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => onDone(false)}>
          {t.ai.cancel}
        </Button>
      </div>
    </form>
  )
}

export function RubricEditor({
  rubric,
  editable,
  section,
  onSection,
  onSaved,
}: {
  rubric: Rubric
  editable: boolean
  section: Section
  onSection: (section: Section) => void
  onSaved: () => void
}) {
  const base = rubric.draft ?? rubric.current ?? rubric.versions[0] ?? null
  const [definition, setDefinition] = useState<RubricDefinition | null>(base?.definition ?? null)
  const [state, setState] = useState<
    'idle' | 'saving' | 'publishing' | 'published' | 'failed' | 'invalid' | 'noDraft' | 'unchanged'
  >('idle')
  const [drafting, setDrafting] = useState(false)
  const [building, setBuilding] = useState(false)
  useEffect(() => {
    setDefinition(base?.definition ?? null)
  }, [base])
  if (!definition) return <p className="e-muted">{t.none}</p>
  const dirty = base ? !sameRubric(base.definition, definition) : true
  const problems = rubricProblems(definition)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

  const save = async () => {
    if (state === 'saving' || state === 'publishing') return
    if (problems.length > 0) return setState('invalid')
    if (!dirty) return setState('unchanged')
    setState('saving')
    try {
      await saveRubricDraft(definition)
      setState('idle')
      onSaved()
    } catch (error) {
      setState(error instanceof SendError && error.status === 400 ? 'invalid' : 'failed')
    }
  }
  const publish = async () => {
    if (state === 'saving' || state === 'publishing') return
    if (problems.length > 0) return setState('invalid')
    if (!dirty && rubric.draft === null) return setState('noDraft')
    setState('publishing')
    try {
      if (dirty) await saveRubricDraft(definition)
      await publishRubric()
      setState('published')
      onSaved()
    } catch (error) {
      setState(
        error instanceof SendError && error.status === 409
          ? 'noDraft'
          : error instanceof SendError && error.status === 400
            ? 'invalid'
            : 'failed',
      )
    }
  }
  const message =
    state === 'published'
      ? t.published
      : state === 'failed'
        ? t.failed
        : state === 'invalid'
          ? t.invalid
          : state === 'noDraft'
            ? t.noDraft
            : state === 'unchanged'
              ? t.unchanged
              : null
  const busy = state === 'saving' || state === 'publishing'

  return (
    <div className="ld-rubric">
      <nav className="ld-rubric-nav" aria-label={t.nav}>
        <ul>
          {sections.map((key) => (
            <li key={key}>
              <button
                type="button"
                className={key === section ? 'on' : undefined}
                aria-current={key === section ? 'true' : undefined}
                onClick={() => onSection(key)}
              >
                <span>
                  {key === 'minimum' ? t.minimum : key === 'visibility' ? t.visibility : messages.parts[key]}
                </span>
                {key === 'minimum' || key === 'visibility' ? null : (
                  <b className="e-num">{definition.parts[key].criteria.length}</b>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="ld-rubric-main">
        <div className="ld-rubric-bar">
          <p className="e-muted">
            {rubricStatus(rubric, today)}
            {dirty && editable ? ` · ${t.unsaved}` : ''}
          </p>
          {editable && !drafting ? (
            <div className="ld-actions">
              {busy ? null : (
                <Button size="sm" onClick={() => setDrafting(true)}>
                  <AiMark />
                  {t.ai.open}
                </Button>
              )}
              <Button size="sm" onClick={() => void save()} aria-busy={state === 'saving'}>
                {state === 'saving' ? t.saving : t.save}
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void publish()}
                aria-busy={state === 'publishing'}
              >
                {state === 'publishing' ? t.publishing : t.publish}
              </Button>
            </div>
          ) : editable ? null : (
            <p className="e-muted">{t.readOnly}</p>
          )}
        </div>
        {message ? (
          <p
            className={state === 'published' ? 'ld-saved' : 'ld-problem'}
            role={state === 'published' ? 'status' : 'alert'}
          >
            {message}
          </p>
        ) : null}
        {editable && problems.length > 0 ? (
          <ul className="ld-problems" aria-label={t.invalid}>
            {problems.map((problem) => (
              <li key={problem} className="ld-problem">
                {problem}
              </li>
            ))}
          </ul>
        ) : null}
        {drafting ? (
          <AiDraft
            criteria={
              definition && section !== 'minimum' && section !== 'visibility'
                ? definition.parts[section].criteria.length
                : 4
            }
            onBusy={setBuilding}
            onDone={(saved) => {
              setDrafting(false)
              if (saved) onSaved()
            }}
          />
        ) : null}
        {building ? null : section === 'minimum' ? (
          <Minimum definition={definition} editable={editable} onChange={setDefinition} />
        ) : section === 'visibility' ? (
          <Visibility />
        ) : (
          <PartEditor definition={definition} part={section} editable={editable} onChange={setDefinition} />
        )}
      </div>
    </div>
  )
}

export function RubricPage() {
  const session = useSession()
  const editable = canEdit(session.roles)
  const [params, setParams] = useSearchParams()
  const section = sectionOf(params.get('part'))
  const { resource, reload } = useReloadable(() => loadRubric)
  return (
    <>
      <TopBar title={t.title} crumb={{ label: t.crumb, to: '/leadership' }} />
      <div className="e-body ld-body">
        <ResourceView resource={resource} loading={t.loading} shape="split" error={messages.failure}>
          {(rubric) => (
            <RubricEditor
              rubric={rubric}
              editable={editable}
              section={section}
              onSection={(next) => setParams(next === 'one_on_one' ? {} : { part: next }, { replace: true })}
              onSaved={reload}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
