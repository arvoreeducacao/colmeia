import { Plus } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { useSearchParams } from 'react-router'
import { plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  createTemplate,
  type FlowKind,
  flowKindSchema,
  loadTemplates,
  SendError,
  type TemplateList,
} from './api.js'
import { messages } from './messages.js'
import { FlowTemplatesLoading } from './settings-loading.js'
import { SettingsTabs } from './settings-tabs.js'
import { TemplateEditor } from './template-editor.js'

function NewTemplateForm({
  list,
  onCreated,
  onCancel,
}: {
  list: TemplateList
  onCreated: (id: string) => void
  onCancel: () => void
}) {
  const id = useId()
  const t = messages.create
  const [kind, setKind] = useState<FlowKind>(list.kinds[0]?.kind ?? 'admission')
  const [name, setName] = useState('')
  const [from, setFrom] = useState<string>('blank')
  const [state, setState] = useState<'idle' | 'busy' | 'duplicate' | 'failed'>('idle')
  const sources = list.kinds.find((group) => group.kind === kind)?.templates ?? []
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    setState('busy')
    try {
      const created = await createTemplate({ kind, name: name.trim(), from: from === 'blank' ? null : from })
      onCreated(created.id)
    } catch (error) {
      setState(error instanceof SendError && error.code === 'duplicate_name' ? 'duplicate' : 'failed')
    }
  }
  return (
    <form className="sg-new" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <h3 id={`${id}-title`} className="sg-new-title">
        {t.title}
      </h3>
      <Select
        size="sm"
        label={t.kind}
        options={list.kinds.map((group) => ({ value: group.kind, label: messages.kinds[group.kind] }))}
        value={kind}
        onChange={(value) => {
          setKind(flowKindSchema.parse(value))
          setFrom('blank')
        }}
      />
      <label className="e-field" htmlFor={`${id}-name`}>
        <span className="e-label">{t.name}</span>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={80}
          required
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Select
        size="sm"
        label={t.from}
        options={[
          { value: 'blank', label: t.blank },
          ...sources.map((template) => ({ value: template.id, label: template.name })),
        ]}
        value={from}
        onChange={setFrom}
      />
      {state === 'duplicate' || state === 'failed' ? (
        <p className="tp-error" role="alert">
          {state === 'duplicate' ? t.duplicate : t.failed}
        </p>
      ) : null}
      <div className="sg-new-foot">
        <Button size="sm" variant="quiet" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={state === 'busy' || !name.trim()}>
          {state === 'busy' ? t.creating : t.submit}
        </Button>
      </div>
    </form>
  )
}

export function TemplateNav({
  list,
  selected,
  onSelect,
}: {
  list: TemplateList
  selected: string | null
  onSelect: (id: string) => void
}) {
  return (
    <ul className="sg-list">
      {list.kinds.map((group) => (
        <li key={group.kind}>
          <h3 className={group.templates.length === 0 ? 'sg-group is-empty' : 'sg-group'}>
            {messages.kinds[group.kind]}
            {group.templates.length === 0 ? <span className="sg-none">{messages.list.none}</span> : null}
          </h3>
          {group.templates.length === 0 ? null : (
            <ul>
              {group.templates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    className={template.id === selected ? 'on' : undefined}
                    aria-current={template.id === selected ? 'true' : undefined}
                    onClick={() => onSelect(template.id)}
                  >
                    <span>{template.name}</span>
                    <span className="sg-count" title={plural(template.activeRequests, messages.list.active)}>
                      {template.activeRequests}
                      <span className="e-visually-hidden">
                        {' '}
                        {plural(template.activeRequests, messages.list.active)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}

export const firstTemplate = (list: TemplateList) =>
  list.kinds.flatMap((group) => group.templates)[0]?.id ?? null

function FlowTemplates() {
  const { resource, reload } = useReloadable(() => loadTemplates)
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  if (resource.status === 'loading') return <FlowTemplatesLoading />
  return (
    <ResourceView resource={resource} loading={messages.loading} shape="table" error={messages.failure}>
      {(list) => {
        const all = list.kinds.flatMap((group) => group.templates)
        const wanted = params.get('template')
        const selected = all.some((template) => template.id === wanted) ? wanted : firstTemplate(list)
        const summary = all.find((template) => template.id === selected)
        const actions = list.kinds.find((group) => group.kind === summary?.kind)?.actions ?? []
        const select = (id: string) => setParams({ template: id })
        return (
          <div className="sg">
            <nav className="sg-side" aria-label={messages.list.label}>
              <TemplateNav list={list} selected={selected} onSelect={select} />
              {creating ? (
                <NewTemplateForm
                  list={list}
                  onCancel={() => setCreating(false)}
                  onCreated={(id) => {
                    setCreating(false)
                    reload()
                    select(id)
                  }}
                />
              ) : (
                <button type="button" className="sg-add" onClick={() => setCreating(true)}>
                  <Plus aria-hidden="true" />
                  {messages.list.add}
                </button>
              )}
            </nav>
            <div className="sg-main">
              {selected ? (
                <TemplateEditor
                  key={selected}
                  templateId={selected}
                  actions={actions}
                  onSaved={reload}
                  focusDocument={selected === wanted ? params.get('document') : null}
                />
              ) : (
                <p className="e-muted">{messages.editor.pick}</p>
              )}
            </div>
          </div>
        )
      }}
    </ResourceView>
  )
}

export function SettingsPage() {
  return (
    <>
      <PageHeader title={messages.title} />
      <SettingsTabs />
      <FlowTemplates />
    </>
  )
}
