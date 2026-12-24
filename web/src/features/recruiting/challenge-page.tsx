import { Code, File, LockKey } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { BriefText } from '../../../../candidate/src/brief.js'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ModelHead } from '../../ui/model-head.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { RecruitingClient } from './api/client.js'
import {
  type ChallengeFile,
  type ChallengeSettings,
  challengeKinds,
  challengeLevels,
  codingLimits,
  codingModels,
  type FullChallenge,
} from './api/schemas.js'
import { CheckLines, canCheck, canPublish, statusDot, useChallengePolling } from './challenge-imports.js'
import { averageLabel } from './challenge-list.js'
import { ChecksEditor, Field } from './challenges-page.js'
import { type CheckRow, formatDollars } from './coding.js'
import { CodingHeader, CodingNav, challengesPath, codingInvitePath } from './coding-nav.js'
import { messages } from './messages.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.challenges
const page = text.page
const NO_LEVEL = 'none'

type Role = keyof typeof page.roles
export type RoledFile = ChallengeFile & { role: Role; key: string }

const limits = { minutes: { min: 5, max: 600 }, budget: codingLimits.budget }

export function filesOf(challenge: FullChallenge): RoledFile[] {
  const roled = (files: readonly ChallengeFile[], role: Role) =>
    files.map((file) => ({ ...file, role, key: `${role}:${file.path}` }))
  return [
    ...roled(challenge.starterFiles, 'starter'),
    ...roled(challenge.hiddenFiles, 'hidden'),
    ...roled(challenge.referenceFiles, 'reference'),
  ]
}

type SettingsForm = {
  title: string
  area: string
  level: string
  kind: FullChallenge['kind']
  minutes: string
  budget: string
  model: string
  visibleCommand: string
  checks: CheckRow[]
}

const formOf = (challenge: FullChallenge): SettingsForm => ({
  title: challenge.title,
  area: challenge.area ?? '',
  level: challenge.level ?? NO_LEVEL,
  kind: challenge.kind,
  minutes: String(challenge.durationMinutes),
  budget: String(challenge.budgetUsd).replace('.', ','),
  model: challenge.model,
  visibleCommand: challenge.visibleCommand ?? '',
  checks: challenge.checks.map((check, index) => ({ ...check, key: `check-${index}` })),
})

export function settingsOf(form: SettingsForm): ChallengeSettings | null {
  const minutes = Number(form.minutes.trim())
  const budget = Number(form.budget.trim().replace(',', '.'))
  const checks = form.checks.map(({ name, command }) => ({ name: name.trim(), command: command.trim() }))
  const inRange = (value: number, { min, max }: { min: number; max: number }) => value >= min && value <= max
  if (
    !form.title.trim() ||
    !Number.isInteger(minutes) ||
    !inRange(minutes, limits.minutes) ||
    !inRange(budget, limits.budget) ||
    checks.some((check) => !check.name || !check.command)
  )
    return null
  return {
    title: form.title.trim(),
    area: form.area.trim() || null,
    level: challengeLevels.find((level) => level === form.level) ?? null,
    kind: form.kind,
    durationMinutes: minutes,
    budgetUsd: budget,
    model: form.model,
    visibleCommand: form.visibleCommand.trim() || null,
    checks,
  }
}

export function ChallengeSettingsForm({
  challenge,
  onSave,
}: {
  challenge: FullChallenge
  onSave: (settings: ChallengeSettings) => Promise<void>
}) {
  const titleId = useId()
  const [form, setForm] = useState(() => formOf(challenge))
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'invalid' | 'conflict' | 'failed'>('idle')
  const edit = (change: Partial<SettingsForm>) => {
    setForm((current) => ({ ...current, ...change }))
    setState('idle')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const settings = settingsOf(form)
    if (!settings) {
      setState('invalid')
      return
    }
    setState('saving')
    onSave(settings).then(
      () => setState('saved'),
      (error: unknown) => setState(error instanceof ApiError && error.status === 409 ? 'conflict' : 'failed'),
    )
  }
  const models = codingModels.some((model) => model === challenge.model)
    ? codingModels.map((model) => ({ value: model as string, label: messages.coding.plan.models[model] }))
    : [
        { value: challenge.model, label: challenge.model },
        ...codingModels.map((model) => ({
          value: model as string,
          label: messages.coding.plan.models[model],
        })),
      ]
  return (
    <form className="rc-plan" aria-labelledby={titleId} onSubmit={submit}>
      <h2 id={titleId} className="rc-plan-heading">
        {page.settings}
      </h2>
      <Field
        label={text.form.fields.title}
        name="title"
        value={form.title}
        maxLength={200}
        onChange={(title) => edit({ title })}
      />
      <Field
        label={page.area}
        name="area"
        value={form.area}
        hint={page.areaHint}
        maxLength={40}
        onChange={(area) => edit({ area })}
      />
      <Select
        label={text.columns.level}
        options={[
          { value: NO_LEVEL, label: text.noLevel },
          ...challengeLevels.map((level) => ({ value: level as string, label: text.levels[level] })),
        ]}
        value={form.level}
        onChange={(level) => edit({ level })}
      />
      <div className="e-field">
        <span className="rc-plan-label" aria-hidden="true">
          {text.columns.kind}
        </span>
        <ChoiceGroup
          label={text.columns.kind}
          choices={challengeKinds.map((kind) => ({ id: kind, label: text.kinds[kind] }))}
          value={form.kind}
          onChange={(kind) => edit({ kind })}
        />
      </div>
      <Field
        label={text.form.fields.durationMinutes}
        name="minutes"
        value={form.minutes}
        hint={interpolate(text.form.hints.minutes, limits.minutes)}
        inputMode="numeric"
        onChange={(minutes) => edit({ minutes })}
      />
      <Field
        label={text.form.fields.budgetUsd}
        name="budget"
        value={form.budget}
        hint={interpolate(text.form.hints.budget, {
          min: formatDollars(limits.budget.min),
          max: formatDollars(limits.budget.max),
        })}
        inputMode="decimal"
        onChange={(budget) => edit({ budget })}
      />
      <Select label={text.model} options={models} value={form.model} onChange={(model) => edit({ model })} />
      <Field
        label={page.visibleCommand}
        name="visibleCommand"
        value={form.visibleCommand}
        hint={page.visibleHint}
        code
        maxLength={2000}
        onChange={(visibleCommand) => edit({ visibleCommand })}
      />
      {challenge.status === 'draft' || challenge.status === 'error' ? (
        <>
          <ChecksEditor rows={form.checks} errors={{}} onChange={(checks) => edit({ checks })} />
          <p className="rc-plan-hint">{page.checksHint}</p>
        </>
      ) : (
        <div>
          <h3 className="rc-plan-label">{text.checkList}</h3>
          <ol className="rc-challenge-checks">
            {challenge.checks.map((check) => (
              <li key={check.name}>
                {check.name}
                <code>{check.command}</code>
              </li>
            ))}
          </ol>
          <p className="rc-plan-hint">{page.checksLocked}</p>
        </div>
      )}
      <div className="rc-plan-foot">
        <Button
          type="submit"
          variant={challenge.status === 'active' || canPublish(challenge) ? 'default' : 'primary'}
          disabled={state === 'saving' || challenge.status === 'checking' || challenge.status === 'archived'}
        >
          {state === 'saving' ? page.saving : page.save}
        </Button>
        <p
          className={
            state === 'idle' || state === 'saving' || state === 'saved' ? 'rc-plan-status' : 'rc-error'
          }
          role="status"
        >
          {state === 'saved'
            ? page.saved
            : state === 'invalid'
              ? page.invalid
              : state === 'conflict'
                ? page.conflict
                : state === 'failed'
                  ? messages.actionFailed
                  : null}
        </p>
      </div>
    </form>
  )
}

const imageTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

function BinaryFile({ file }: { file: { path: string; content: string } }) {
  const type = imageTypes[file.path.split('.').at(-1)?.toLowerCase() ?? '']
  if (!type) return <p className="rc-plan-hint">{page.binaryFile}</p>
  return (
    <img
      className="rc-challenge-image"
      src={`data:${type};base64,${file.content}`}
      alt={interpolate(page.imageFile, { path: file.path })}
    />
  )
}

type Tab = 'brief' | 'rubric' | 'file'

export function ChallengeReader({ challenge }: { challenge: FullChallenge }) {
  const [tab, setTab] = useState<Tab>('brief')
  const [chosen, setChosen] = useState<string | null>(null)
  const files = filesOf(challenge)
  const file = files.find((item) => item.key === chosen)
  const tabs = (['brief', 'rubric'] as Tab[]).concat(file ? ['file'] : [])
  return (
    <div className="rc-challenge-reader">
      <section className="rc-plan" aria-label={plural(files.length, page.files)}>
        <h2 className="rc-plan-heading">{plural(files.length, page.files)}</h2>
        <ul className="rc-challenge-files">
          {files.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                aria-current={tab === 'file' && item.key === chosen ? 'true' : undefined}
                onClick={() => {
                  setChosen(item.key)
                  setTab('file')
                }}
              >
                <File aria-hidden="true" />
                <code>{item.path}</code>
                <Chip outlined={item.role === 'starter'}>{page.roles[item.role]}</Chip>
              </button>
            </li>
          ))}
        </ul>
        <p className="rc-plan-hint">{page.filesHint}</p>
      </section>
      <section className="rc-plan">
        <FilterTabs
          label={page.tabsLabel}
          tabs={tabs.map((id) => ({
            id,
            label: id === 'file' ? (file?.path.split('/').at(-1) ?? page.tabs.file) : page.tabs[id],
          }))}
          value={tab}
          onChange={setTab}
        />
        <p className="rc-plan-hint">
          {tab === 'brief'
            ? page.briefNote
            : tab === 'rubric'
              ? page.rubricNote
              : page.roles[file?.role ?? 'hidden']}
        </p>
        {tab === 'brief' ? (
          <BriefText text={challenge.brief} titled />
        ) : tab === 'rubric' ? (
          <BriefText text={challenge.rubric} titled />
        ) : file?.encoding ? (
          <BinaryFile file={file} />
        ) : (
          <pre className="rc-challenge-code">{file?.content}</pre>
        )}
      </section>
    </div>
  )
}

export type ChallengePageClient = Pick<
  RecruitingClient,
  'saveChallenge' | 'publishChallenge' | 'unpublishChallenge' | 'archiveChallenge' | 'checkChallenge'
>

export function ChallengeView({
  challenge,
  client,
  onChange,
  onReload,
  onArchived,
}: {
  challenge: FullChallenge
  client: ChallengePageClient
  onChange: (challenge: FullChallenge) => void
  onReload: () => Promise<void>
  onArchived: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [archiving, setArchiving] = useState<'closed' | 'open' | 'busy' | 'failed'>('closed')
  const run = (action: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setNotice('')
    action()
      .then(onReload)
      .then(
        () => setNotice(done),
        (error: unknown) =>
          setNotice(error instanceof ApiError && error.status === 409 ? page.refused : messages.actionFailed),
      )
      .finally(() => setBusy(false))
  }
  const active = challenge.status === 'active'
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={text.title}
        title={challenge.title}
        summary={[
          challenge.area ?? text.noArea,
          challenge.level ? text.levels[challenge.level] : text.noLevel,
          text.kinds[challenge.kind],
          plural(challenge.durationMinutes, text.minutes),
          plural(challenge.usage.attempts, text.used),
          ...(challenge.usage.averagePassed === null
            ? []
            : [`${text.columns.average}: ${averageLabel(challenge.usage)}`]),
        ].join(' · ')}
        actions={
          <>
            {challenge.status === 'archived' ? null : (
              <ConfirmPopover
                open={archiving !== 'closed'}
                onOpenChange={(open) => setArchiving(open ? 'open' : 'closed')}
                trigger={
                  <Button variant="quiet" disabled={busy}>
                    {page.archive}
                  </Button>
                }
                title={page.archiveTitle}
                text={page.archiveText}
                confirmLabel={text.confirm}
                cancelLabel={text.cancel}
                busy={archiving === 'busy'}
                error={archiving === 'failed' ? messages.actionFailed : null}
                onConfirm={() => {
                  setArchiving('busy')
                  client.archiveChallenge(challenge.id).then(onArchived, () => setArchiving('failed'))
                }}
              />
            )}
            {active ? (
              <>
                <Button
                  disabled={busy}
                  onClick={() => run(() => client.unpublishChallenge(challenge.id), page.unpublished)}
                >
                  {page.unpublish}
                </Button>
                <ButtonLink variant="primary" to={`${codingInvitePath}?challenge=${challenge.id}`}>
                  {page.invite}
                </ButtonLink>
              </>
            ) : canPublish(challenge) ? (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => run(() => client.publishChallenge(challenge.id), page.published)}
              >
                {page.publish}
              </Button>
            ) : null}
          </>
        }
      />
      <CodingNav place="challenges" />
      <p className="rc-challenge-status">
        <StatusDot status={statusDot(challenge.status)} />
        {messages.imports.status[challenge.status]}
        <span className="e-muted" role="status">
          {notice}
        </span>
      </p>
      <div className="rc-invite">
        <ChallengeReader challenge={challenge} />
        <aside className="rc-invite-side rc-challenge-side">
          <ChallengeSettingsForm
            key={`${challenge.id}:${challenge.status}`}
            challenge={challenge}
            onSave={(settings) => client.saveChallenge(challenge.id, settings).then(onChange)}
          />
          {active && !challenge.checkReport ? null : (
            <section className="rc-plan">
              <h2 className="rc-plan-heading">{page.checks}</h2>
              <CheckLines challenge={challenge} />
              {canCheck(challenge) ? (
                <div>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => run(() => client.checkChallenge(challenge.id), '')}
                  >
                    {challenge.checkReport ? messages.imports.recheck : messages.imports.check}
                  </Button>
                </div>
              ) : null}
            </section>
          )}
          <section className="rc-plan">
            <h2 className="rc-plan-heading">
              {page.traps} <span className="e-muted e-num">{challenge.traps.length}</span>
            </h2>
            {challenge.traps.length ? (
              <ul className="rc-challenge-traps">
                {challenge.traps.map((trap) => (
                  <li key={trap.label}>
                    {trap.label}
                    {trap.description ? <small>{trap.description}</small> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rc-plan-hint">{page.noTraps}</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

export function ChallengePage() {
  const { client } = useRecruiting()
  const { challengeId = '' } = useParams()
  const navigate = useNavigate()
  const load = useCallback(() => client.getChallenge(challengeId), [client, challengeId])
  const { state, reload, replace } = useLoader(load)
  const refresh = useCallback(async () => replace(await load()), [load, replace])
  const challenge = state.status === 'ready' ? state.data : null
  useChallengePolling(challenge ? [challenge] : null, refresh)
  const title = challenge?.title ?? text.title
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  const status = state.status === 'error' && state.error instanceof ApiError ? state.error.status : null
  return (
    <>
      <CodingHeader place="challenges" />
      <h1 className="e-visually-hidden">{title}</h1>
      {challenge ? (
        <ChallengeView
          challenge={challenge}
          client={client}
          onChange={(next) => replace({ ...next, usage: challenge.usage })}
          onReload={refresh}
          onArchived={() => navigate(challengesPath)}
        />
      ) : state.status === 'loading' ? (
        <BoardLoading eyebrow={messages.codingBoard.nav.title} title={text.title} shape="split" tabs />
      ) : status === 403 ? (
        <div className="e-body">
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        </div>
      ) : status === 404 || status === 400 ? (
        <div className="e-body">
          <EmptyState
            icon={Code}
            title={page.missing}
            action={<ButtonLink to={challengesPath}>{page.back}</ButtonLink>}
          />
        </div>
      ) : (
        <LoadError onRetry={reload} />
      )}
    </>
  )
}
