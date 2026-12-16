import { FlowArrow, Plugs, Plus } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { NavLink, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  createTemplate,
  currentOf,
  type FlowKind,
  flowKindSchema,
  loadTemplate,
  loadTemplates,
  SendError,
  type TemplateList,
} from './api.js'
import { messages } from './messages.js'
import { TemplateEditor } from './template-editor.js'

export type SettingsTab = 'flows' | 'connections'

function Tabs() {
  return (
    <nav className="sg-tabs" aria-label={messages.tabs.label}>
      <NavLink to="/settings/flows" className={({ isActive }) => (isActive ? 'on' : undefined)}>
        <FlowArrow aria-hidden="true" />
        {messages.tabs.flows}
      </NavLink>
      <NavLink to="/settings/connections" className={({ isActive }) => (isActive ? 'on' : undefined)}>
        <Plugs aria-hidden="true" />
        {messages.tabs.connections}
      </NavLink>
    </nav>
  )
}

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
        <input
          id={`${id}-name`}
          className="st-input"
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
          <h3 className="sg-group">{messages.kinds[group.kind]}</h3>
          {group.templates.length === 0 ? (
            <p className="sg-none">{messages.list.none}</p>
          ) : (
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
                <TemplateEditor key={selected} templateId={selected} actions={actions} onSaved={reload} />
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

export type BoardLink = { id: string; name: string; kind: FlowKind; board: string | null }

async function loadBoards(signal: AbortSignal): Promise<BoardLink[]> {
  const list = await loadTemplates(signal)
  const all = list.kinds.flatMap((group) => group.templates)
  return Promise.all(
    all.map(async (summary) => {
      const template = await loadTemplate(summary.id, signal)
      return {
        id: summary.id,
        name: summary.name,
        kind: summary.kind,
        board: currentOf(template)?.definition.board ?? null,
      }
    }),
  )
}

export function BoardList({ boards }: { boards: readonly BoardLink[] }) {
  const t = messages.connections
  if (!boards.some((link) => link.board)) return <p className="e-muted">{t.noneWithBoard}</p>
  return (
    <ul className="sg-boards">
      {boards.map((link) => (
        <li key={link.id}>
          <NavLink to={`/settings/flows?template=${encodeURIComponent(link.id)}`}>
            <b>{link.name}</b>
            <span className="e-muted">{messages.kinds[link.kind]}</span>
          </NavLink>
          <span className="sg-board">
            <StatusDot status={link.board ? 'ok' : 'idle'} />
            {link.board ? interpolate(t.boardOf, { board: link.board }) : t.noBoard}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Connections() {
  const resource = useResource(loadBoards)
  const t = messages.connections
  return (
    <div className="sg-connections">
      <section className="sg-conn" aria-labelledby="sg-boards">
        <h2 id="sg-boards">{t.boards}</h2>
        <p className="e-muted">{t.boardsLead}</p>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="list"
          rows={3}
          error={messages.failure}
        >
          {(boards) => <BoardList boards={boards} />}
        </ResourceView>
      </section>
      <section className="sg-conn" aria-labelledby="sg-others">
        <h2 id="sg-others">{t.others}</h2>
        <p className="e-muted">{t.othersLead}</p>
      </section>
    </div>
  )
}

export function SettingsPage({ tab }: { tab: SettingsTab }) {
  return (
    <>
      <PageHeader title={messages.title} />
      <Tabs />
      {tab === 'flows' ? <FlowTemplates /> : <Connections />}
    </>
  )
}
