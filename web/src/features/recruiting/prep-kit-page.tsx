import { ArrowDown, ArrowUp, LockKey, Plus, Trash } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FileDrop } from '../../ui/file-drop.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { Select } from '../../ui/select.js'
import { downloadText } from '../learning/training-csv.js'
import { type Challenge, type PrepKit, prepLimits } from './api/schemas.js'
import { Field } from './challenges-page.js'
import { formatDollars } from './coding.js'
import { CodingHeader, CodingNav } from './coding-nav.js'
import { locale } from './format.js'
import { messages } from './messages.js'
import {
  emptyLink,
  emptySection,
  exportedKit,
  firstErrorKey,
  formOf,
  importedKit,
  type LinkRow,
  linkKey,
  moveItem,
  type PrepErrors,
  type PrepForm,
  type SectionRow,
  sectionKey,
  validatePrep,
} from './prep-kit.js'
import { LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.prep

type SaveState = 'idle' | 'saving' | 'saved' | 'invalid' | 'failed'

const MAX_KIT_BYTES = 256 * 1024

type Removed =
  | { kind: 'section'; index: number; row: SectionRow }
  | { kind: 'link'; sectionKey: string; section: number; index: number; row: LinkRow }

const errorText = (errors: PrepErrors, key: string) => {
  const code = errors[key]
  return code ? text.errors[code] : undefined
}

const rangeNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })

const monthName = new Intl.DateTimeFormat(locale, { month: 'long' })

const range = (min: number, max: number) =>
  interpolate(text.range, { min: rangeNumber.format(min), max: rangeNumber.format(max) })

function LinkEditor({
  link,
  section,
  index,
  errors,
  onChange,
  onRemove,
}: {
  link: LinkRow
  section: number
  index: number
  errors: PrepErrors
  onChange: (patch: Partial<LinkRow>) => void
  onRemove: () => void
}) {
  return (
    <div className="rc-prep-link">
      <div className="rc-coding-row-head">
        <b>{interpolate(text.linkLabel, { number: index + 1 })}</b>
        <Button
          size="sm"
          variant="quiet"
          aria-label={interpolate(text.removeLink, { number: index + 1, section: section + 1 })}
          onClick={onRemove}
        >
          <Trash aria-hidden="true" />
        </Button>
      </div>
      <div className="rc-prep-link-grid">
        <Field
          label={text.linkTitle}
          name={linkKey(section, index, 'title')}
          value={link.title}
          maxLength={prepLimits.linkTitle}
          error={errorText(errors, linkKey(section, index, 'title'))}
          onChange={(title) => onChange({ title })}
        />
        <Field
          label={text.linkUrl}
          name={linkKey(section, index, 'url')}
          value={link.url}
          hint={text.linkUrlHint}
          code
          maxLength={prepLimits.url}
          error={errorText(errors, linkKey(section, index, 'url'))}
          onChange={(url) => onChange({ url })}
        />
      </div>
      <Field
        label={text.linkWhy}
        name={linkKey(section, index, 'why')}
        value={link.why}
        hint={text.linkWhyHint}
        maxLength={prepLimits.why}
        error={errorText(errors, linkKey(section, index, 'why'))}
        onChange={(why) => onChange({ why })}
      />
    </div>
  )
}

function SectionEditor({
  section,
  index,
  count,
  errors,
  onChange,
  onMove,
  onRemove,
  onAddLink,
  onRemoveLink,
}: {
  section: SectionRow
  index: number
  count: number
  errors: PrepErrors
  onChange: (next: SectionRow) => void
  onMove: (to: number) => void
  onRemove: () => void
  onAddLink: () => void
  onRemoveLink: (at: number) => void
}) {
  const titleId = useId()
  const number = index + 1
  const linksError = errorText(errors, `sections.${index}.links`)
  const updateLink = (at: number, patch: Partial<LinkRow>) =>
    onChange({ ...section, links: section.links.map((link, i) => (i === at ? { ...link, ...patch } : link)) })
  return (
    <li className="rc-box rc-prep-section" aria-labelledby={titleId}>
      <div className="rc-coding-row-head">
        <h3 id={titleId} className="rc-prep-section-h" tabIndex={-1} data-section-head={section.key}>
          {interpolate(text.sectionLabel, { number })}
        </h3>
        <span className="rc-prep-section-tools">
          <Button
            size="sm"
            variant="quiet"
            disabled={index === 0}
            aria-label={interpolate(text.moveUp, { number })}
            data-move-up={number}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="quiet"
            disabled={index === count - 1}
            aria-label={interpolate(text.moveDown, { number })}
            data-move-down={number}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="quiet"
            aria-label={interpolate(text.removeSection, { number })}
            onClick={onRemove}
          >
            <Trash aria-hidden="true" />
          </Button>
        </span>
      </div>
      <Field
        label={text.sectionTitle}
        name={sectionKey(index, 'title')}
        value={section.title}
        maxLength={prepLimits.sectionTitle}
        error={errorText(errors, sectionKey(index, 'title'))}
        onChange={(title) => onChange({ ...section, title })}
      />
      <Field
        label={text.sectionBody}
        name={sectionKey(index, 'body')}
        value={section.body}
        multiline
        rows={4}
        maxLength={prepLimits.sectionBody}
        error={errorText(errors, sectionKey(index, 'body'))}
        onChange={(body) => onChange({ ...section, body })}
      />
      <fieldset className="rc-prep-links">
        <legend className="rc-coding-legend">{text.links}</legend>
        {linksError ? (
          <p className="rc-error" role="alert">
            {linksError}
          </p>
        ) : null}
        {section.links.map((link, at) => (
          <LinkEditor
            key={link.key}
            link={link}
            section={index}
            index={at}
            errors={errors}
            onChange={(patch) => updateLink(at, patch)}
            onRemove={() => onRemoveLink(at)}
          />
        ))}
        {section.links.length < prepLimits.links ? (
          <span>
            <Button size="sm" onClick={onAddLink}>
              <Plus aria-hidden="true" />
              {text.addLink}
            </Button>
          </span>
        ) : null}
      </fieldset>
    </li>
  )
}

const practiceChoices = (['off', 'free', 'challenge'] as const).map((id) => ({
  id,
  label: text.practiceChoices[id],
}))

const opensChoices = (['invite', 'days'] as const).map((id) => ({ id, label: text.opensChoices[id] }))

function PracticeEditor({
  form,
  challenges,
  errors,
  onChange,
}: {
  form: PrepForm
  challenges: readonly Challenge[]
  errors: PrepErrors
  onChange: (patch: Partial<PrepForm>) => void
}) {
  const titleId = useId()
  const options = challenges.map((challenge) => ({ value: challenge.id, label: challenge.title }))
  const withChallenge = form.enabled && form.mode === 'challenge'
  return (
    <section className="rc-box rc-prep-practice" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-prep-h">
        {text.practice}
        <HelpTip label={text.practice} text={text.practiceHelp} />
      </h2>
      <ChoiceGroup
        label={text.practice}
        choices={practiceChoices}
        value={form.enabled ? form.mode : 'off'}
        onChange={(choice) =>
          onChange(choice === 'off' ? { enabled: false } : { enabled: true, mode: choice })
        }
      />
      <p className="rc-box-note">{text.practiceNotes[form.enabled ? form.mode : 'off']}</p>
      {withChallenge && challenges.length === 0 ? (
        <p className="rc-error" role="alert">
          {text.practiceNoChallenges}
        </p>
      ) : form.enabled ? (
        <div className="rc-prep-practice-grid">
          {withChallenge ? (
            <Select
              className="rc-prep-wide"
              label={text.practiceChallenge}
              hint={text.practiceChallengeHint}
              placeholder={text.practiceChallengePlaceholder}
              options={options}
              value={
                form.challengeId && options.some((o) => o.value === form.challengeId)
                  ? form.challengeId
                  : null
              }
              error={errorText(errors, 'challengeId')}
              onChange={(challengeId) => onChange({ challengeId })}
            />
          ) : null}
          <Field
            label={text.practiceMinutes}
            name="minutes"
            value={form.minutes}
            inputMode="numeric"
            hint={range(prepLimits.minutes.min, prepLimits.minutes.max)}
            error={errorText(errors, 'minutes')}
            onChange={(minutes) => onChange({ minutes })}
          />
          <Field
            label={text.practiceBudget}
            name="budgetUsd"
            value={form.budgetUsd}
            inputMode="decimal"
            hint={range(prepLimits.budget.min, prepLimits.budget.max)}
            error={errorText(errors, 'budgetUsd')}
            onChange={(budgetUsd) => onChange({ budgetUsd })}
          />
        </div>
      ) : null}
    </section>
  )
}

function BringEditor({ form, onChange }: { form: PrepForm; onChange: (patch: Partial<PrepForm>) => void }) {
  const titleId = useId()
  const skillsHint = useId()
  const claudeMdHint = useId()
  const mcpHint = useId()
  return (
    <section className="rc-box rc-prep-practice" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-prep-h">
        {text.bring}
        <HelpTip label={text.bring} text={text.bringHelp} />
      </h2>
      <div className="rc-prep-bring">
        <Checkbox
          checked={form.bring.skills}
          aria-describedby={skillsHint}
          onChange={(skills) => onChange({ bring: { ...form.bring, skills } })}
        >
          {text.bringSkills}
        </Checkbox>
        <p id={skillsHint}>{text.bringSkillsHint}</p>
      </div>
      <div className="rc-prep-bring">
        <Checkbox
          checked={form.bring.claudeMd}
          aria-describedby={claudeMdHint}
          onChange={(claudeMd) => onChange({ bring: { ...form.bring, claudeMd } })}
        >
          {text.bringClaudeMd}
        </Checkbox>
        <p id={claudeMdHint}>{text.bringClaudeMdHint}</p>
      </div>
      <div className="rc-prep-bring">
        <Checkbox
          checked={form.bring.mcpServers}
          aria-describedby={mcpHint}
          onChange={(mcpServers) => onChange({ bring: { ...form.bring, mcpServers } })}
        >
          {text.bringMcp}
        </Checkbox>
        <p id={mcpHint}>{text.bringMcpHint}</p>
      </div>
    </section>
  )
}

function SpendEditor({
  form,
  spentUsd,
  savedCapUsd,
  errors,
  onChange,
}: {
  form: PrepForm
  spentUsd: number
  savedCapUsd: number
  errors: PrepErrors
  onChange: (patch: Partial<PrepForm>) => void
}) {
  const titleId = useId()
  const reached = spentUsd >= savedCapUsd
  return (
    <section className="rc-box rc-prep-practice" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-prep-h">
        {text.spend}
        <HelpTip label={text.spend} text={text.spendHelp} />
      </h2>
      <p className="rc-prep-spent">
        <strong className="e-num">{formatDollars(spentUsd)}</strong>{' '}
        <span className="e-muted">
          {interpolate(text.spendOf, {
            cap: formatDollars(savedCapUsd),
            month: monthName.format(new Date()),
          })}
        </span>
      </p>
      <span className="rc-meter" aria-hidden="true">
        <i style={{ width: `${Math.min(100, (spentUsd / savedCapUsd) * 100)}%` }} />
      </span>
      {reached ? (
        <p className="rc-error" role="alert">
          {text.spendReached}
        </p>
      ) : null}
      <div className="rc-prep-practice-grid">
        <Field
          label={text.monthlyAi}
          name="monthlyAiUsd"
          value={form.monthlyAiUsd}
          inputMode="decimal"
          hint={range(prepLimits.monthlyAi.min, prepLimits.monthlyAi.max)}
          error={errorText(errors, 'monthlyAiUsd')}
          onChange={(monthlyAiUsd) => onChange({ monthlyAiUsd })}
        />
        <Field
          label={text.personAi}
          name="personAiUsd"
          value={form.personAiUsd}
          inputMode="decimal"
          hint={text.personAiHint}
          error={errorText(errors, 'personAiUsd')}
          onChange={(personAiUsd) => onChange({ personAiUsd })}
        />
      </div>
    </section>
  )
}

function OpensEditor({
  form,
  errors,
  onChange,
}: {
  form: PrepForm
  errors: PrepErrors
  onChange: (patch: Partial<PrepForm>) => void
}) {
  const titleId = useId()
  return (
    <section className="rc-box rc-prep-practice" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-prep-h">
        {text.opens}
        <HelpTip label={text.opens} text={text.opensHelp} />
      </h2>
      <ChoiceGroup
        label={text.opens}
        choices={opensChoices}
        value={form.opensEarly ? 'invite' : 'days'}
        onChange={(choice) => onChange({ opensEarly: choice === 'invite' })}
      />
      {form.opensEarly ? null : (
        <div className="rc-prep-practice-grid">
          <Field
            label={text.opensDays}
            name="opensDays"
            value={form.opensDays}
            inputMode="numeric"
            hint={range(prepLimits.opensDays.min, prepLimits.opensDays.max)}
            error={errorText(errors, 'opensDays')}
            onChange={(opensDays) => onChange({ opensDays })}
          />
        </div>
      )}
    </section>
  )
}

function ShareKit({
  saved,
  standard,
  onLoad,
}: {
  saved: PrepKit
  standard: PrepKit
  onLoad: (kit: PrepKit, notice: string) => void
}) {
  const titleId = useId()
  const [error, setError] = useState<string>()
  const take = async (file: File) => {
    const kit = file.size > MAX_KIT_BYTES ? null : importedKit(await file.text().catch(() => ''))
    setError(kit ? undefined : text.share.unreadable)
    if (kit) onLoad(kit, interpolate(text.share.loaded, { name: file.name }))
  }
  return (
    <section className="rc-box rc-prep-practice" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-prep-h">
        {text.share.title}
        <HelpTip label={text.share.title} text={text.share.help} />
      </h2>
      <FileDrop
        label={text.share.file}
        hint={text.share.hint}
        error={error}
        accept=".json,application/json"
        onFile={(file) => void take(file)}
      />
      <div className="rc-prep-share">
        <Button
          size="sm"
          onClick={() => downloadText(text.share.fileName, exportedKit(saved), 'application/json')}
        >
          {text.share.download}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          onClick={() =>
            onLoad(
              { ...standard, monthlyAiUsd: saved.monthlyAiUsd, personAiUsd: saved.personAiUsd },
              text.share.reset,
            )
          }
        >
          {text.share.standard}
        </Button>
      </div>
    </section>
  )
}

function PrepHead() {
  return (
    <>
      <ModelHead
        eyebrow={messages.codingBoard.nav.title}
        title={messages.codingBoard.nav.places.prep}
        summary={text.intro}
      />
      <CodingNav place="prep" />
    </>
  )
}

export function PrepKitView({
  kit,
  standard,
  challenges,
  spentUsd,
  onSave,
}: {
  kit: PrepKit
  standard: PrepKit
  spentUsd: number
  challenges: readonly Challenge[]
  onSave: (kit: PrepKit) => Promise<PrepKit>
}) {
  const sectionsId = useId()
  const [form, setForm] = useState<PrepForm>(() => formOf(kit))
  const [saved, setSaved] = useState(kit)
  const [loaded, setLoaded] = useState('')
  const savedJson = JSON.stringify(saved)
  const [savedCapUsd, setSavedCapUsd] = useState(kit.monthlyAiUsd)
  const [errors, setErrors] = useState<PrepErrors>({})
  const [state, setState] = useState<SaveState>('idle')
  const formRef = useRef<HTMLFormElement>(null)
  const [retired, setRetired] = useState<ReadonlySet<string>>(() => new Set())
  const [removed, setRemoved] = useState<Removed | null>(null)
  const offered = useMemo(
    () => challenges.filter((challenge) => !retired.has(challenge.id)),
    [challenges, retired],
  )
  const activeIds = useMemo(() => new Set(offered.map((challenge) => challenge.id)), [offered])

  const draft = validatePrep(form, activeIds)
  const dirty = draft.kit ? JSON.stringify(draft.kit) !== savedJson : true

  useEffect(() => {
    if (!dirty) return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])

  const focusLater = (selector: string, fallback?: string) =>
    requestAnimationFrame(() => {
      const root = formRef.current
      const target =
        root?.querySelector<HTMLElement>(selector) ??
        (fallback ? root?.querySelector<HTMLElement>(fallback) : null)
      target?.focus()
    })

  const patch = (next: Partial<PrepForm>) => {
    setForm((current) => ({ ...current, ...next }))
    if (state !== 'saving') setState('idle')
  }
  const setSections = (sections: SectionRow[]) => {
    patch({ sections })
    setErrors({})
  }
  const removeSection = (index: number) => {
    const row = form.sections[index]
    if (!row) return
    setSections(form.sections.filter((_, at) => at !== index))
    setRemoved({ kind: 'section', index, row })
    const next = form.sections[index + 1] ?? form.sections[index - 1]
    focusLater(next ? `[data-section-head="${next.key}"]` : '[data-add-section]', '[data-undo]')
  }
  const removeLink = (index: number, at: number) => {
    const section = form.sections[index]
    const row = section?.links[at]
    if (!section || !row) return
    setSections(
      form.sections.map((item, i) =>
        i === index ? { ...item, links: item.links.filter((_, j) => j !== at) } : item,
      ),
    )
    setRemoved({ kind: 'link', sectionKey: section.key, section: index, index: at, row })
    focusLater(`[data-section-head="${section.key}"]`)
  }
  const undo = () => {
    if (!removed) return
    if (removed.kind === 'section') {
      const sections = [...form.sections]
      sections.splice(removed.index, 0, removed.row)
      setSections(sections)
      focusLater(`[data-section-head="${removed.row.key}"]`)
    } else {
      setSections(
        form.sections.map((item) => {
          if (item.key !== removed.sectionKey) return item
          const links = [...item.links]
          links.splice(removed.index, 0, removed.row)
          return { ...item, links }
        }),
      )
      focusLater(`[name="${linkKey(removed.section, removed.index, 'title')}"]`)
    }
    setRemoved(null)
  }

  const focusFirstError = () =>
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validatePrep(form, activeIds)
    if (result.errors) {
      setErrors(result.errors)
      setState('invalid')
      if (firstErrorKey(result.errors)) focusFirstError()
      return
    }
    setErrors({})
    setRemoved(null)
    setLoaded('')
    setState('saving')
    onSave(result.kit).then(
      (saved) => {
        setForm(formOf(saved))
        setSaved(saved)
        setSavedCapUsd(saved.monthlyAiUsd)
        setState('saved')
      },
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 422) {
          if (result.kit.practice.challengeId)
            setRetired((current) => new Set([...current, result.kit.practice.challengeId as string]))
          setErrors({ challengeId: 'practiceChallenge' })
          setState('invalid')
          focusFirstError()
          return
        }
        setState('failed')
      },
    )
  }

  const status =
    state === 'saving'
      ? text.saving
      : state === 'saved'
        ? text.saved
        : state === 'invalid'
          ? text.invalid
          : state === 'failed'
            ? text.failed
            : loaded || (dirty ? text.unsaved : '')

  return (
    <form ref={formRef} className="e-body rc-prep" onSubmit={submit} noValidate>
      <PrepHead />
      <div className="rc-box rc-prep-how">
        <Field
          label={text.howWeWork}
          name="howWeWork"
          value={form.howWeWork}
          multiline
          rows={6}
          hint={text.howWeWorkHint}
          maxLength={prepLimits.howWeWork}
          error={errorText(errors, 'howWeWork')}
          onChange={(howWeWork) => patch({ howWeWork })}
        />
      </div>
      <section className="rc-prep-sections" aria-labelledby={sectionsId}>
        <h2 id={sectionsId} className="rc-prep-h">
          {text.sections} <span className="e-muted e-num">{form.sections.length}</span>
          <HelpTip label={text.sections} text={text.sectionsHelp} />
        </h2>
        {form.sections.length === 0 ? <p className="rc-box-note">{text.noSections}</p> : null}
        <ol className="rc-prep-section-list">
          {form.sections.map((section, index) => (
            <SectionEditor
              key={section.key}
              section={section}
              index={index}
              count={form.sections.length}
              errors={errors}
              onChange={(next) => {
                patch({ sections: form.sections.map((item, at) => (at === index ? next : item)) })
              }}
              onMove={(to) => {
                setSections(moveItem(form.sections, index, to))
                focusLater(
                  `[data-move-${to < index ? 'up' : 'down'}="${to + 1}"]:not(:disabled)`,
                  `[data-section-head="${section.key}"]`,
                )
              }}
              onRemove={() => removeSection(index)}
              onAddLink={() => {
                patch({
                  sections: form.sections.map((item, at) =>
                    at === index ? { ...item, links: [...item.links, emptyLink()] } : item,
                  ),
                })
                focusLater(`[name="${linkKey(index, section.links.length, 'title')}"]`)
              }}
              onRemoveLink={(at) => removeLink(index, at)}
            />
          ))}
        </ol>
        {form.sections.length < prepLimits.sections ? (
          <span>
            <Button
              size="sm"
              data-add-section
              onClick={() => {
                setSections([...form.sections, emptySection()])
                focusLater(`[name="${sectionKey(form.sections.length, 'title')}"]`)
              }}
            >
              <Plus aria-hidden="true" />
              {text.addSection}
            </Button>
          </span>
        ) : null}
      </section>
      <OpensEditor form={form} errors={errors} onChange={patch} />
      <PracticeEditor form={form} challenges={offered} errors={errors} onChange={patch} />
      <BringEditor form={form} onChange={patch} />
      <SpendEditor
        form={form}
        spentUsd={spentUsd}
        savedCapUsd={savedCapUsd}
        errors={errors}
        onChange={patch}
      />
      <ShareKit
        saved={saved}
        standard={standard}
        onLoad={(next, notice) => {
          setForm(formOf(next))
          setErrors({})
          setRemoved(null)
          setState('idle')
          setLoaded(notice)
        }}
      />
      <div className="rc-prep-actions">
        <Button type="submit" variant="primary" disabled={state === 'saving'}>
          {text.save}
        </Button>
        <p className={state === 'failed' || state === 'invalid' ? 'rc-error' : 'rc-box-note'} role="status">
          {status}
        </p>
        {removed ? (
          <p className="rc-box-note rc-prep-undo" role="status">
            {removed.kind === 'section'
              ? interpolate(text.removedSection, { number: removed.index + 1 })
              : interpolate(text.removedLink, { number: removed.index + 1, section: removed.section + 1 })}
            <Button size="sm" variant="quiet" data-undo onClick={undo}>
              {text.undo}
            </Button>
          </p>
        ) : null}
      </div>
    </form>
  )
}

export function PrepKitLoading() {
  return (
    <div className="e-body rc-prep" role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <PrepHead />
      <div className="rc-box" aria-hidden="true">
        <span className="rc-prep-h">{text.howWeWork}</span>
        <i className="sk-bone rc-bone-textarea" />
      </div>
      <div className="rc-prep-sections" aria-hidden="true">
        <span className="rc-prep-h">{text.sections}</span>
        {[0, 1].map((key) => (
          <div key={key} className="rc-box">
            <i className="sk-bone rc-bone-card-title" />
            <i className="sk-bone rc-prep-bone-input" />
            <i className="sk-bone rc-bone-textarea" />
            {key === 1 ? <i className="sk-bone rc-prep-bone-link" /> : null}
            <i className="sk-bone rc-prep-bone-button" />
          </div>
        ))}
        <i className="sk-bone rc-prep-bone-button" />
      </div>
      <div className="rc-box" aria-hidden="true">
        <span className="rc-prep-h">{text.practice}</span>
        <i className="sk-bone rc-bone-line short" />
        <i className="sk-bone rc-prep-bone-input" />
        <span className="rc-prep-practice-grid">
          <i className="sk-bone rc-prep-bone-input" />
          <i className="sk-bone rc-prep-bone-input" />
        </span>
      </div>
      <span className="rc-prep-actions" aria-hidden="true">
        <i className="sk-bone rc-prep-bone-button" />
      </span>
    </div>
  )
}

export function PrepKitPage() {
  const { client } = useRecruiting()
  const load = useCallback(async () => {
    const [{ kit, standard }, challenges, spentUsd] = await Promise.all([
      client.getPrepKit(),
      client.listChallenges('active'),
      client.getCodingSpend(),
    ])
    return { kit, standard, challenges, spentUsd }
  }, [client])
  const { state, reload } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  const body = () => {
    if (state.status === 'loading') return <PrepKitLoading />
    if (state.status === 'error') {
      if (state.error instanceof ApiError && state.error.status === 403)
        return (
          <div className="e-body">
            <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
          </div>
        )
      return <LoadError onRetry={reload} />
    }
    return (
      <PrepKitView
        kit={state.data.kit}
        standard={state.data.standard}
        challenges={state.data.challenges}
        spentUsd={state.data.spentUsd}
        onSave={(kit) => client.savePrepKit(kit)}
      />
    )
  }

  return (
    <>
      <CodingHeader place="prep" />
      <h1 className="e-visually-hidden">{text.title}</h1>
      {body()}
    </>
  )
}
