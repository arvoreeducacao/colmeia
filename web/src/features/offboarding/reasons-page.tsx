import { Plus, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { guideTitle } from '../../../../src/offboarding/script-guide.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Dialog } from '../../ui/dialog.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { templateLink } from '../admission/journey-step.js'
import { loadTemplates } from '../settings/api.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  changeExitSettings,
  changeReason,
  createReason,
  type DecidedBy,
  DuplicateReason,
  type ExitReason,
  type ExitSettings,
  loadExitSettings,
  loadReasons,
} from './api.js'
import { messages } from './messages.js'
import { Crumb } from './offboarding-page.js'

const t = messages.reasons
const MIN_NAME = 2

export function reasonProblem(error: unknown): string | null {
  if (!(error instanceof DuplicateReason)) return null
  return error.archived ? t.form.duplicateArchived : t.form.duplicate
}

export function ReasonForm({
  reason,
  save,
  onClose,
}: {
  reason: ExitReason | null
  save: (decidedBy: DecidedBy, name: string) => Promise<void>
  onClose: () => void
}) {
  const f = t.form
  const [name, setName] = useState(reason?.name ?? '')
  const [decidedBy, setDecidedBy] = useState<DecidedBy>(reason?.decidedBy ?? 'person')
  const [problem, setProblem] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const busy = state === 'busy'
  const ids = useFieldIds({ label: f.name, error: problem ?? undefined })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (busy) return
    if (next.length < MIN_NAME) {
      setProblem(f.short)
      return
    }
    if (next === reason?.name) {
      onClose()
      return
    }
    setState('busy')
    setProblem(null)
    try {
      await save(decidedBy, next)
      onClose()
    } catch (error) {
      const duplicate = reasonProblem(error)
      setProblem(duplicate)
      setState(duplicate ? 'idle' : 'failed')
    }
  }
  return (
    <form className="of-reason-form" noValidate onSubmit={(event) => void submit(event)}>
      {reason ? null : (
        <RadioGroup
          label={f.decidedBy}
          look="pill"
          name="decidedBy"
          value={decidedBy}
          onChange={setDecidedBy}
          options={[
            { value: 'person', label: f.person },
            { value: 'company', label: f.company },
          ]}
        />
      )}
      <div className="e-field">
        <FieldLabel ids={ids} label={f.name} />
        <Input
          id={ids.controlId}
          value={name}
          maxLength={80}
          autoComplete="off"
          aria-invalid={problem ? true : undefined}
          aria-describedby={ids.describedBy}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        <FieldNotes ids={ids} error={problem ?? undefined} />
      </div>
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
      <div className="of-reason-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {f.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? f.saving : f.save}
        </Button>
      </div>
    </form>
  )
}

export type ReasonActions = {
  add: () => void
  rename: (reason: ExitReason) => void
  archive: (reason: ExitReason, archived: boolean) => Promise<boolean>
}

function ArchiveReason({ reason, archive }: { reason: ExitReason; archive: ReasonActions['archive'] }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async () => {
    setBusy(true)
    const done = await archive(reason, true)
    setBusy(false)
    setFailed(!done)
    if (done) setOpen(false)
  }
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setFailed(false)
      }}
      trigger={
        <Button size="sm" variant="tertiary" aria-label={interpolate(t.archiveNamed, { name: reason.name })}>
          {t.archive}
        </Button>
      }
      title={interpolate(t.archiveTitle, { name: reason.name })}
      text={t.archiveText}
      confirmLabel={t.archive}
      cancelLabel={t.form.cancel}
      busy={busy}
      error={failed ? t.failed : null}
      onConfirm={() => void run()}
    />
  )
}

function RestoreReason({ reason, archive }: { reason: ExitReason; archive: ReasonActions['archive'] }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const run = async () => {
    setState('busy')
    setState((await archive(reason, false)) ? 'idle' : 'failed')
  }
  return (
    <>
      {state === 'failed' ? (
        <span className="e-field-error" role="alert">
          {t.failed}
        </span>
      ) : null}
      <Button
        size="sm"
        variant="tertiary"
        disabled={state === 'busy'}
        aria-label={interpolate(t.restoreNamed, { name: reason.name })}
        onClick={() => void run()}
      >
        {t.restore}
      </Button>
    </>
  )
}

type SwitchText = Record<
  'title' | 'on' | 'off' | 'turnOn' | 'turnOff' | 'onTitle' | 'onText' | 'offTitle' | 'offText' | 'saving',
  string
>

function SettingSwitch({
  id,
  text: o,
  on,
  canChange,
  change,
}: {
  id: string
  text: SwitchText
  on: boolean
  canChange: boolean
  change: (on: boolean) => Promise<void>
}) {
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const run = async () => {
    setState('busy')
    try {
      await change(!on)
      setAsking(false)
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <section aria-labelledby={id}>
      <h3 className="of-reasons-title" id={id}>
        {o.title}
      </h3>
      <div className="of-reason of-own-asks">
        <span className="of-reason-name">
          <StatusDot status={on ? 'ok' : 'idle'} /> {on ? o.on : o.off}
        </span>
        {canChange ? <Button onClick={() => setAsking(true)}>{on ? o.turnOff : o.turnOn}</Button> : null}
      </div>
      <AlertDialog
        open={asking}
        onOpenChange={(open) => {
          setAsking(open)
          if (!open) setState('idle')
        }}
        title={on ? o.offTitle : o.onTitle}
        text={on ? o.offText : o.onText}
        confirmLabel={state === 'busy' ? o.saving : on ? o.turnOff : o.turnOn}
        cancelLabel={t.form.cancel}
        busy={state === 'busy'}
        error={state === 'failed' ? t.failed : null}
        onConfirm={() => void run()}
      />
    </section>
  )
}

type SettingProps = { settings: ExitSettings; change: (on: boolean) => Promise<void> }

export const OwnAsksSwitch = ({ settings, change }: SettingProps) => (
  <SettingSwitch
    id="of-own-asks"
    text={t.own}
    on={settings.ownAsks}
    canChange={settings.canChange}
    change={change}
  />
)

export const LeadersReadSwitch = ({ settings, change }: SettingProps) => (
  <SettingSwitch
    id="of-leaders-read"
    text={t.leaders}
    on={settings.leadersReadReason}
    canChange={settings.canChange}
    change={change}
  />
)

export function LeaderScripts({ templates }: { templates: readonly { id: string; name: string }[] }) {
  if (templates.length === 0) return null
  return (
    <section aria-labelledby="of-leader-scripts">
      <h3 className="of-reasons-title" id="of-leader-scripts">
        {t.scripts.title}
      </h3>
      <ul className="of-reasons">
        {templates.map((template) => (
          <li key={template.id} className="of-reason">
            <span className="of-reason-name">{template.name}</span>
            <ButtonLink
              size="sm"
              variant="tertiary"
              to={templateLink(template.id, guideTitle('person'))}
              aria-label={interpolate(t.scripts.editNamed, { name: template.name })}
            >
              {t.scripts.edit}
            </ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

export const OldReasonsLink = () => (
  <section aria-labelledby="of-old-reasons">
    <h3 className="of-reasons-title" id="of-old-reasons">
      {t.old.title}
    </h3>
    <div className="of-reason">
      <span className="of-reason-name">{t.old.row}</span>
      <ButtonLink size="sm" variant="tertiary" to="/offboardings/settings/old-reasons">
        {t.old.open}
      </ButtonLink>
    </div>
  </section>
)

export function ReasonsView({
  reasons,
  actions,
  own = null,
  old = null,
}: {
  own?: ReactNode
  old?: ReactNode
  reasons: readonly ExitReason[]
  actions: ReasonActions
}) {
  const archived = reasons.filter((reason) => reason.archived)
  const groups = [
    ...(['person', 'company'] as const).map((id) => ({
      id: id as DecidedBy | 'archived',
      items: reasons.filter((reason) => reason.decidedBy === id && !reason.archived),
    })),
    ...(archived.length > 0 ? [{ id: 'archived' as const, items: archived }] : []),
  ]
  return (
    <div className="e-model">
      <ModelHead
        title={t.title}
        summary={t.summary}
        actions={
          <Button variant="primary" onClick={actions.add}>
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
        }
      />
      {own}
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`of-reasons-${group.id}`}>
          <h3 className="of-reasons-title" id={`of-reasons-${group.id}`}>
            {t.groups[group.id]}
          </h3>
          <ul className="of-reasons">
            {group.items.length === 0 ? <li className="of-reasons-none">{t.none}</li> : null}
            {group.items.map((reason) => (
              <li key={reason.id} className="of-reason">
                <span className="of-reason-name">{reason.name}</span>
                <span className="of-reason-buttons">
                  {reason.archived ? (
                    <RestoreReason reason={reason} archive={actions.archive} />
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="tertiary"
                        aria-label={interpolate(t.renameNamed, { name: reason.name })}
                        onClick={() => actions.rename(reason)}
                      >
                        {t.rename}
                      </Button>
                      <ArchiveReason reason={reason} archive={actions.archive} />
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {old}
    </div>
  )
}

export function ExitReasonsPage() {
  const { resource, reload } = useReloadable(() => async (signal) => {
    const [reasons, settings, flows] = await Promise.all([
      loadReasons(signal),
      loadExitSettings(signal),
      loadTemplates(signal),
    ])
    const templates = flows.kinds.find((group) => group.kind === 'offboarding')?.templates ?? []
    return { reasons, settings, templates }
  })
  const [editing, setEditing] = useState<ExitReason | 'new' | null>(null)
  const mergesReasons = useSession().roles.includes('people_team')
  const reason = editing === 'new' ? null : editing
  return (
    <>
      <Crumb name={t.title} />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="groups" heading error={t.failure}>
          {({ reasons, settings, templates }) => (
            <ReasonsView
              own={
                <>
                  <OwnAsksSwitch
                    settings={settings}
                    change={async (ownAsks) => {
                      await changeExitSettings({ ownAsks })
                      reload()
                    }}
                  />
                  <LeadersReadSwitch
                    settings={settings}
                    change={async (leadersReadReason) => {
                      await changeExitSettings({ leadersReadReason })
                      reload()
                    }}
                  />
                  <LeaderScripts templates={templates} />
                </>
              }
              old={mergesReasons ? <OldReasonsLink /> : null}
              reasons={reasons}
              actions={{
                add: () => setEditing('new'),
                rename: setEditing,
                archive: async (item, archived) => {
                  try {
                    await changeReason(item.id, { archived })
                    reload()
                    return true
                  } catch {
                    return false
                  }
                },
              }}
            />
          )}
        </ResourceView>
      </div>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={reason ? t.form.rename : t.form.add}
        className="of-reason-dialog"
      >
        {editing === null ? null : (
          <ReasonForm
            reason={reason}
            save={async (decidedBy, name) => {
              if (reason) await changeReason(reason.id, { name })
              else await createReason(decidedBy, name)
              reload()
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  )
}
