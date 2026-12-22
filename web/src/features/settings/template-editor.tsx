import { Books, Lightbulb, Play } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { flowAnchors } from '../../../../src/flows/model.js'
import { isScriptGuide, scriptDeciders } from '../../../../src/offboarding/script-guide.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Input, Textarea } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  currentOf,
  type DraftTest,
  dismissSuggestion,
  draftOf,
  type FlowDefinition,
  loadSuggestions,
  loadTemplate,
  publishedOf,
  publishTemplate,
  SendError,
  type Suggestion,
  saveDraft,
  type Template,
  testTemplate,
} from './api.js'
import {
  addStep,
  changeStep,
  definitionProblems,
  removeStep,
  sameDefinition,
  stepSummary,
} from './definition.js'
import { messages } from './messages.js'
import { ScriptGuides } from './script-guides.js'
import { TemplateEditorLoading } from './settings-loading.js'
import { type Action, StepList } from './step-editor.js'

const text = messages.editor
const rules = messages.rules
const none = 'none'
const testLimit = 4

type Status = { kind: 'ok' | 'error'; text: string } | null

function errorText(error: unknown): string {
  const code = error instanceof SendError ? error.code : null
  return code && code in text.errors ? text.errors[code as keyof typeof text.errors] : text.errors.failed
}

function Rules({
  definition,
  onChange,
}: {
  definition: FlowDefinition
  onChange: (change: Partial<FlowDefinition>) => void
}) {
  const id = useId()
  return (
    <fieldset className="tp-rules">
      <legend className="tp-rules-title">{rules.label}</legend>
      <Select
        size="sm"
        label={rules.startsWith}
        options={(['request', 'application_hired'] as const).map((value) => ({
          value,
          label: rules.triggers[value],
        }))}
        value={definition.startsWith}
        onChange={(startsWith) => onChange({ startsWith })}
      />
      <Select
        size="sm"
        label={rules.anchor}
        options={flowAnchors.map((value) => ({
          value,
          label: rules.anchors[value],
        }))}
        value={definition.anchor}
        onChange={(anchor) => onChange({ anchor })}
      />
      <Select
        size="sm"
        label={rules.planApprover}
        options={[
          { value: none, label: rules.nobody },
          ...(['people_team', 'leader', 'payroll'] as const).map((value) => ({
            value,
            label: messages.owners[value],
          })),
        ]}
        value={definition.planApprover ?? none}
        onChange={(value) =>
          onChange({ planApprover: value === none ? null : (value as FlowDefinition['planApprover']) })
        }
      />
      <label className="e-field" htmlFor={`${id}-board`}>
        <span className="e-label">{rules.board}</span>
        <Input
          id={`${id}-board`}
          size="sm"
          className="tp-board"
          value={definition.board ?? ''}
          maxLength={60}
          placeholder={rules.boardNone}
          onChange={(event) => onChange({ board: event.target.value.trim() ? event.target.value : null })}
        />
      </label>
    </fieldset>
  )
}

function Suggestions({
  templateId,
  onApply,
}: {
  templateId: string
  onApply: (suggestion: Suggestion) => void
}) {
  const [list, setList] = useState<Suggestion[]>([])
  useEffect(() => {
    let live = true
    setList([])
    loadSuggestions(templateId).then((suggestions) => {
      if (live) setList(suggestions)
    })
    return () => {
      live = false
    }
  }, [templateId])
  const first = list[0]
  if (!first) return null
  const drop = (suggestion: Suggestion) => setList((current) => current.filter((item) => item !== suggestion))
  return (
    <section className="tp-suggestion" aria-label={messages.suggestions.from}>
      <Lightbulb aria-hidden="true" />
      <p>
        <b>{messages.suggestions.from}</b> {first.text}
      </p>
      <div className="tp-suggestion-actions">
        <Button
          size="sm"
          onClick={() => {
            onApply(first)
            drop(first)
          }}
        >
          {messages.suggestions.apply}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          onClick={() => {
            drop(first)
            void dismissSuggestion(templateId, first.text).catch(() => undefined)
          }}
        >
          {messages.suggestions.dismiss}
        </Button>
        {list.length > 1 ? (
          <span className="tp-more">
            {interpolate(messages.suggestions.more, { count: list.length - 1 })}
          </span>
        ) : null}
      </div>
    </section>
  )
}

export function TestResults({ tests, onClose }: { tests: readonly DraftTest[]; onClose: () => void }) {
  const t = messages.testPanel
  return (
    <section className="tp-test" aria-label={t.title}>
      <div className="tp-test-head">
        <h3 className="tp-panel-title">{t.title}</h3>
        <Button size="sm" variant="quiet" onClick={onClose}>
          {t.close}
        </Button>
      </div>
      <p className="e-muted">{tests.length ? t.lead : t.empty}</p>
      <ul>
        {tests.map((test) => {
          const skipped = test.steps.filter((step) => step.skipped).map((step) => step.name)
          return (
            <li key={test.requestId}>
              <b className="tp-test-title">{test.title}</b>
              <p>{test.plan.summary}</p>
              {skipped.length ? <small>{interpolate(t.skipped, { names: skipped.join(', ') })}</small> : null}
              {test.plan.missing.length ? (
                <small>{interpolate(t.missing, { items: test.plan.missing.join(', ') })}</small>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const placeholder = /\[cole aqui[^\]]*\]/i

const sameTitle = (a: string, b: string) =>
  a
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim() ===
  b
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

function Documents({
  documents,
  guides = null,
  focus,
  onChange,
}: {
  documents: FlowDefinition['documents']
  guides?: ReactNode
  focus: string | null
  onChange: (documents: FlowDefinition['documents']) => void
}) {
  const id = useId()
  const target = focus ? documents.findIndex((document) => sameTitle(document.title, focus)) : -1
  useEffect(() => {
    if (target < 0) return
    const field = document.getElementById(`${id}-${target}`)
    field?.scrollIntoView({ block: 'center' })
    if (field instanceof HTMLTextAreaElement) field.focus()
  }, [id, target])
  return (
    <section className="tp-docs" aria-label={messages.documentsPanel.title}>
      <h3 className="tp-panel-title">{messages.documentsPanel.title}</h3>
      {documents.length || guides ? (
        <ul className="tp-doc-list">
          {guides}
          {documents.map((item, index) =>
            isScriptGuide(item.title) ? null : (
              <li key={item.title} className="tp-doc">
                <label htmlFor={`${id}-${index}`}>{item.title}</label>
                {placeholder.test(item.body) ? (
                  <small className="tp-doc-missing">{messages.documentsPanel.missing}</small>
                ) : null}
                <Textarea
                  id={`${id}-${index}`}
                  rows={4}
                  value={item.body}
                  onChange={(event) =>
                    onChange(
                      documents.map((current, position) =>
                        position === index ? { ...current, body: event.target.value } : current,
                      ),
                    )
                  }
                />
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="e-muted">{messages.documentsPanel.empty}</p>
      )}
    </section>
  )
}

export function TemplateEditorView({
  template,
  actions,
  onSaved,
  focusDocument = null,
}: {
  template: Template
  actions: readonly Action[]
  onSaved: () => void
  focusDocument?: string | null
}) {
  const current = currentOf(template)
  const saved = current?.definition
  const [definition, setDefinition] = useState<FlowDefinition | undefined>(saved)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'publish' | 'test' | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [tests, setTests] = useState<DraftTest[] | null>(null)
  const [showDocuments, setShowDocuments] = useState(focusDocument !== null)
  if (!definition || !saved || !current) return <p className="e-muted">{text.pick}</p>
  const draft = draftOf(template)
  const published = publishedOf(template)
  const hasGuides = template.kind === 'offboarding'
  const read = definition.documents.filter((document) => !(hasGuides && isScriptGuide(document.title))).length
  const dirty = !sameDefinition(definition, saved)
  const invalid = definitionProblems(definition)
  const summary = stepSummary(definition.steps)
  const edit = (next: FlowDefinition) => {
    setDefinition(next)
    setStatus(null)
  }
  const run = async (kind: 'save' | 'publish' | 'test') => {
    if (busy) return
    if (kind === 'test' && dirty) {
      setStatus({ kind: 'error', text: text.testNeedsSave })
      return
    }
    if (kind === 'save' && invalid.length > 0) {
      setStatus({ kind: 'error', text: text.saveNeedsSteps })
      return
    }
    setBusy(kind)
    setStatus(null)
    try {
      if (kind === 'save') {
        await saveDraft(template.id, definition)
        setStatus({ kind: 'ok', text: text.saved })
        onSaved()
      } else if (kind === 'publish') {
        await publishTemplate(template.id)
        setStatus({ kind: 'ok', text: text.publishedNow })
        onSaved()
      } else {
        setTests((await testTemplate(template.id, testLimit)).tests)
      }
    } catch (error) {
      setStatus({ kind: 'error', text: errorText(error) })
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="tp" aria-labelledby="tp-title">
      <div className="tp-head">
        <div>
          <p className="tp-kind">{messages.kinds[template.kind]}</p>
          <h2 id="tp-title">{template.name}</h2>
        </div>
        <span className="e-chip tp-state">
          <span className={draft || dirty ? 'tp-dot is-draft' : 'tp-dot'} aria-hidden="true" />
          {draft
            ? interpolate(text.draft, { version: draft.version })
            : interpolate(text.published, { version: published?.version ?? current.version })}
        </span>
        {dirty ? <span className="tp-unsaved">{text.unsaved}</span> : null}
        {!dirty && !draft ? <span className="tp-idle">{text.upToDate}</span> : null}
        <span className="tp-sp" />
        <Button
          size="sm"
          variant="quiet"
          aria-expanded={showDocuments}
          onClick={() => setShowDocuments((value) => !value)}
        >
          <Books aria-hidden="true" />
          {plural(read + (hasGuides ? scriptDeciders.length : 0), text.documents)}
        </Button>
        <Button size="sm" aria-busy={busy === 'test' || undefined} onClick={() => void run('test')}>
          <Play aria-hidden="true" />
          {busy === 'test' ? text.testing : interpolate(text.test, { count: testLimit })}
        </Button>
        {dirty ? (
          <Button
            size="sm"
            variant="primary"
            aria-busy={busy === 'save' || undefined}
            onClick={() => void run('save')}
          >
            {busy === 'save' ? text.saving : text.save}
          </Button>
        ) : draft ? (
          <Button
            size="sm"
            variant="primary"
            aria-busy={busy === 'publish' || undefined}
            onClick={() => void run('publish')}
          >
            {busy === 'publish' ? text.publishing : interpolate(text.publish, { version: draft.version })}
          </Button>
        ) : null}
      </div>
      {status ? (
        <p
          className={status.kind === 'ok' ? 'tp-status' : 'tp-status tp-error'}
          role={status.kind === 'ok' ? 'status' : 'alert'}
        >
          {status.text}
        </p>
      ) : null}
      {showDocuments ? (
        <Documents
          documents={definition.documents}
          guides={
            hasGuides ? (
              <ScriptGuides
                definition={definition}
                saved={saved}
                editors={template.editors}
                versions={template.versions}
                focus={focusDocument}
                onChange={(documents) => edit({ ...definition, documents })}
              />
            ) : null
          }
          focus={focusDocument}
          onChange={(documents) => edit({ ...definition, documents })}
        />
      ) : null}
      <Rules definition={definition} onChange={(change) => edit({ ...definition, ...change })} />
      <Suggestions
        templateId={template.id}
        onApply={(suggestion) => {
          edit(suggestion.definition)
          setOpen(null)
          setStatus({ kind: 'ok', text: messages.suggestions.applied })
        }}
      />
      {tests ? <TestResults tests={tests} onClose={() => setTests(null)} /> : null}
      {summary.total > 0 ? (
        <p className="tp-summary">
          {[
            plural(summary.total, messages.steps.summary.total),
            plural(summary.agent, messages.steps.summary.agent),
            plural(summary.approval, messages.steps.summary.approval),
          ].join(' · ')}
        </p>
      ) : null}
      <StepList
        steps={definition.steps}
        anchor={definition.anchor}
        actions={actions}
        open={open}
        onOpen={setOpen}
        onChange={(key, change) => edit(changeStep(definition, key, change))}
        onRemove={(key) => {
          edit(removeStep(definition, key))
          setOpen(null)
        }}
        onAdd={() => {
          const next = addStep(definition)
          edit(next)
          setOpen(next.steps.at(-1)?.key ?? null)
        }}
      />
    </section>
  )
}

export function TemplateEditor({
  templateId,
  actions,
  onSaved,
  focusDocument = null,
}: {
  templateId: string
  actions: readonly Action[]
  onSaved: () => void
  focusDocument?: string | null
}) {
  const { resource, reload } = useReloadable(() => (signal) => loadTemplate(templateId, signal))
  if (resource.status === 'loading') return <TemplateEditorLoading />
  return (
    <ResourceView resource={resource} loading={text.loading} shape="table" error={messages.failure}>
      {(template) => (
        <TemplateEditorView
          key={template.id}
          template={template}
          actions={actions}
          focusDocument={focusDocument}
          onSaved={() => {
            reload()
            onSaved()
          }}
        />
      )}
    </ResourceView>
  )
}
