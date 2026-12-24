import { ArrowLeft, Plus, Trash, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { gapsOf } from '../../../../src/policies/model.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import {
  type Audience,
  createPolicy,
  type Editable,
  loadPolicy,
  type PolicyDraft,
  publishPolicy,
  savePolicyDraft,
} from './api.js'
import { policiesMessages as t } from './messages.js'
import { clock, type EditorSection, joinBody, splitBody } from './view.js'

type Origin = { title: string; audience: Audience; body: string; aiText: Map<string, string> }

function AutoText({
  value,
  label,
  className,
  describedBy,
  onChange,
}: {
  value: string
  label: string
  className: string
  describedBy?: string
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <textarea
      ref={ref}
      className={className}
      aria-label={label}
      aria-describedby={describedBy}
      value={value}
      rows={1}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function GapTags({ text }: { text: string }) {
  const gaps = gapsOf(text)
  if (gaps.length === 0) return null
  return (
    <ul className="po-gaps" aria-label={t.editor.gapLabel}>
      {gaps.map((gap, index) => (
        <li key={`${gap}:${gaps.indexOf(gap, index)}`} className="po-gap">
          <WarningCircle aria-hidden="true" weight="fill" />
          {gap}
        </li>
      ))}
    </ul>
  )
}

function SectionField({
  section,
  aiText,
  onChange,
  onRemove,
}: {
  section: EditorSection
  aiText: string | undefined
  onChange: (change: Partial<EditorSection>) => void
  onRemove: () => void
}) {
  const fresh = section.ai && aiText === section.text
  const captionId = `po-cap-${section.key}`
  const field = (
    <>
      <div className="po-section-head">
        <input
          className="e-control e-control-md e-input po-heading"
          aria-label={t.editor.headingLabel}
          value={section.heading}
          onChange={(event) => onChange({ heading: event.target.value })}
        />
        <Button variant="quiet" size="sm" aria-label={t.editor.removeSection} onClick={onRemove}>
          <Trash aria-hidden="true" />
        </Button>
      </div>
      <AutoText
        value={section.text}
        label={interpolate(t.editor.textLabel, { heading: section.heading })}
        className={
          section.ai
            ? 'e-control e-input e-textarea po-text e-ai-wash'
            : 'e-control e-input e-textarea po-text'
        }
        describedBy={fresh ? captionId : undefined}
        onChange={(text) => onChange({ text })}
      />
      <GapTags text={`${section.heading}\n${section.text}`} />
      {fresh ? (
        <span className="po-ai-caption" id={captionId}>
          <AiMark />
          {t.editor.aiCaption}
        </span>
      ) : null}
    </>
  )
  if (!section.ai) return <li className="po-section">{field}</li>
  return <li className={fresh ? 'po-section e-ai-draft' : 'po-section e-ai-draft is-owned'}>{field}</li>
}

export function PolicyEditor({ initial, policyId }: { initial: Editable | null; policyId: string | null }) {
  const navigate = useNavigate()
  const start = initial?.version
  const [origin, setOrigin] = useState<Origin>(() => {
    const split = splitBody(start?.body ?? '', start?.aiSections ?? [])
    return {
      title: start?.title ?? '',
      audience: start?.audience ?? 'everyone',
      body: start?.body ?? '',
      aiText: new Map(split.sections.filter((s) => s.ai).map((s) => [s.heading, s.text])),
    }
  })
  const [title, setTitle] = useState(origin.title)
  const [audience, setAudience] = useState<Audience>(origin.audience)
  const [parts, setParts] = useState(() => splitBody(start?.body ?? '', start?.aiSections ?? []))
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null)
  const [error, setError] = useState(false)
  const [line, setLine] = useState<string | null>(null)
  const [blocked, setBlocked] = useState<{ reason: string; at: string } | null>(null)
  const [draftOpen, setDraftOpen] = useState(initial ? initial.summary.draft !== null : true)
  const body = joinBody(parts.intro, parts.sections)
  const dirty =
    title !== origin.title || audience !== origin.audience || body !== joinBody(...splitArgs(origin))
  const ready = title.trim() !== '' && body.trim() !== ''
  const draft = (): PolicyDraft => ({ title: title.trim(), audience, body })
  const keep = () =>
    setOrigin({
      title,
      audience,
      body,
      aiText: new Map(
        parts.sections
          .filter((s) => s.ai && origin.aiText.get(s.heading) === s.text)
          .map((s) => [s.heading, s.text]),
      ),
    })
  const save = async (): Promise<string | null> => {
    if (policyId === null) {
      const created = await createPolicy(draft())
      keep()
      navigate(`/policies/${created.id}`, { replace: true })
      return created.id
    }
    await savePolicyDraft(policyId, draft())
    keep()
    return policyId
  }
  const run = async (kind: 'save' | 'publish') => {
    if (busy !== null) return
    const reason = blockedReason(kind)
    setBlocked(reason === null ? null : { reason, at: snapshot })
    if (reason !== null) return
    setBusy(kind)
    setError(false)
    try {
      const id = dirty || policyId === null ? await save() : policyId
      if (kind === 'save' || id === null) {
        setDraftOpen(true)
        setLine(interpolate(t.editor.saved, { time: clock(new Date().toISOString()) }))
        return
      }
      await publishPolicy(id)
      setDraftOpen(false)
      setLine(interpolate(t.editor.publishedLine, { time: clock(new Date().toISOString()) }))
    } catch {
      setError(true)
    } finally {
      setBusy(null)
    }
  }
  const change = (key: string, patch: Partial<EditorSection>) =>
    setParts((current) => ({
      ...current,
      sections: current.sections.map((section) => (section.key === key ? { ...section, ...patch } : section)),
    }))
  const gaps = gapsOf(`${title}\n${body}`).length
  const canPublish = ready && gaps === 0 && (dirty || draftOpen)
  const blockedReason = (kind: 'save' | 'publish'): string | null => {
    if (!ready) return t.editor.notReady
    if (kind === 'save') return !dirty && policyId !== null ? t.editor.unchanged : null
    if (gaps > 0) return plural(gaps, t.editor.gaps)
    return canPublish ? null : t.editor.nothingToPublish
  }
  const snapshot = `${title}\u0000${audience}\u0000${body}`
  const shownBlock = blocked?.at === snapshot ? blocked.reason : null
  return (
    <form
      className="po-editor"
      onSubmit={(event) => {
        event.preventDefault()
        void run('publish')
      }}
    >
      <section className="e-card po-card">
        <label className="po-field">
          <span>{t.editor.titleLabel}</span>
          <input
            className="e-control e-control-md e-input"
            value={title}
            placeholder={t.editor.titlePlaceholder}
            onChange={(event) => setTitle(event.target.value)}
          />
          <GapTags text={title} />
        </label>
        <div className="po-field">
          <span className="po-label">
            {t.audience.label}
            <HelpTip label={t.audience.label} text={t.audience.help} />
          </span>
          <ChoiceGroup
            label={t.audience.label}
            choices={[
              { id: 'everyone', label: t.audience.everyone },
              { id: 'leaders', label: t.audience.leaders },
            ]}
            value={audience}
            onChange={setAudience}
          />
        </div>
      </section>
      <section className="e-card po-card" aria-labelledby="po-sections-title">
        <h2 id="po-sections-title" className="e-h2 po-h2">
          {t.editor.sections}
          <HelpTip label={t.editor.sections} text={t.editor.sectionsHelp} />
        </h2>
        <div className="po-field">
          <span aria-hidden="true">{t.editor.intro}</span>
          <AutoText
            value={parts.intro}
            label={t.editor.intro}
            className="e-control e-input e-textarea po-text"
            onChange={(intro) => setParts((current) => ({ ...current, intro }))}
          />
          <GapTags text={parts.intro} />
        </div>
        <ol className="po-sections">
          {parts.sections.map((section) => (
            <SectionField
              key={section.key}
              section={section}
              aiText={origin.aiText.get(section.heading)}
              onChange={(patch) => change(section.key, patch)}
              onRemove={() =>
                setParts((current) => ({
                  ...current,
                  sections: current.sections.filter((item) => item.key !== section.key),
                }))
              }
            />
          ))}
        </ol>
        <Button
          variant="quiet"
          size="sm"
          className="po-add"
          onClick={() =>
            setParts((current) => ({
              ...current,
              sections: [...current.sections, { key: `n${Date.now()}`, heading: '', text: '', ai: false }],
            }))
          }
        >
          <Plus aria-hidden="true" />
          {t.editor.addSection}
        </Button>
      </section>
      <footer className="po-editor-foot">
        {error ? (
          <p className="e-field-error" role="alert">
            {t.editor.failure}
          </p>
        ) : shownBlock ? (
          <p className="e-field-error" role="alert">
            {shownBlock}
          </p>
        ) : line ? (
          <p className="po-line e-fresh" role="status">
            {line}
          </p>
        ) : gaps > 0 ? (
          <p className="po-line po-gap-line">
            <WarningCircle aria-hidden="true" weight="fill" />
            {plural(gaps, t.editor.gaps)}
          </p>
        ) : !canPublish && ready ? (
          <p className="po-line">{t.editor.nothingToPublish}</p>
        ) : null}
        <div className="po-editor-actions">
          <Button aria-busy={busy === 'save'} onClick={() => void run('save')}>
            {busy === 'save' ? t.editor.saving : t.editor.save}
          </Button>
          <Button type="submit" variant="primary" aria-busy={busy === 'publish'}>
            {busy === 'publish' ? t.editor.publishing : t.editor.publish}
          </Button>
        </div>
      </footer>
    </form>
  )
}

function splitArgs(origin: Origin): [string, EditorSection[]] {
  const split = splitBody(origin.body, [])
  return [split.intro, split.sections]
}

function Back() {
  return (
    <Link className="po-back" to="/policies">
      <ArrowLeft aria-hidden="true" />
      {t.editor.back}
    </Link>
  )
}

export function NewPolicyPage() {
  return (
    <>
      <PageHeader title={t.editor.newTitle} meta={<Back />} />
      <div className="e-body po-body">
        <PolicyEditor initial={null} policyId={null} />
      </div>
    </>
  )
}

export function PolicyEditorPage() {
  const { policyId = '' } = useParams()
  const load = useCallback((signal: AbortSignal) => loadPolicy(policyId)(signal), [policyId])
  const resource = useResource(load)
  const title = resource.status === 'ready' ? resource.data.version.title : t.editor.newTitle
  const version = resource.status === 'ready' ? resource.data.version : null
  return (
    <>
      <PageHeader
        title={title}
        meta={
          <>
            <Back />
            {version ? (
              <span className="po-version">
                {interpolate(version.publishedAt ? t.editor.version : t.editor.draftOf, {
                  version: version.version,
                })}
              </span>
            ) : null}
          </>
        }
      />
      <div className="e-body po-body">
        <ResourceView
          resource={resource}
          loading={t.editor.loading}
          shape="form"
          rows={5}
          error={t.board.failure}
        >
          {(data) => <PolicyEditor key={policyId} initial={data} policyId={policyId} />}
        </ResourceView>
      </div>
    </>
  )
}
