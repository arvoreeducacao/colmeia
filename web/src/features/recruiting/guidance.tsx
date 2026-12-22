import { CaretRight, GearSix, Scales } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { type GuidanceEntry, guidanceMaxLength } from './api/schemas.js'
import { ApprovalDeliverySettings } from './approval-delivery.js'
import { formatClock, formatNumber, formatRelativeTime } from './format.js'
import { LinkedInSettings } from './linkedin.js'
import { MailboxNotice, MailboxSettings } from './mailbox.js'
import { StandardApprovalSettings } from './message-approval.js'
import { messages } from './messages.js'
import { ExampleDataTag, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.guidance

export const settingsPath = '/openings/settings'

export function canWriteGuidance(roles: Session['roles']): boolean {
  return roles.some((role) => role === 'people_team' || role === 'admin')
}

export function lastChangeLine(entry: NonNullable<GuidanceEntry>, now: Date): string {
  const when = formatRelativeTime(entry.updatedAt, now)
  return entry.updatedBy
    ? interpolate(text.lastChange, { who: entry.updatedBy.name, when })
    : interpolate(text.lastChangeUnknown, { when })
}

function EmptyGuidance() {
  return (
    <div className="rc-guidance-empty">
      <Scales aria-hidden="true" />
      <p>
        <b>{text.empty.title}</b>
        <span>{text.empty.reader}</span>
      </p>
    </div>
  )
}

export function GuidanceReader({ entry, now }: { entry: GuidanceEntry; now: Date }) {
  if (!entry) return <EmptyGuidance />
  return (
    <div className="rc-guidance-read">
      <p className="rc-guidance-body">{entry.body}</p>
      <p className="rc-box-note">{lastChangeLine(entry, now)}</p>
    </div>
  )
}

export function GuidanceEditor({
  label,
  hideLabel = false,
  entry,
  now,
  onSave,
}: {
  label: string
  hideLabel?: boolean
  entry: GuidanceEntry
  now: Date
  onSave: (body: string) => Promise<GuidanceEntry>
}) {
  const inputId = useId()
  const hintId = useId()
  const saved = entry?.body ?? ''
  const [value, setValue] = useState(saved)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'cleared' | 'failed'>('idle')
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const changed = value.trim() !== saved

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!changed) return
    setState('saving')
    onSave(value).then(
      (next) => {
        setValue(next?.body ?? '')
        setSavedAt(new Date())
        setState(next ? 'saved' : 'cleared')
      },
      () => setState('failed'),
    )
  }

  return (
    <form className="rc-guidance-form" onSubmit={submit}>
      <label htmlFor={inputId} className={hideLabel ? 'e-visually-hidden' : 'rc-guidance-label'}>
        {label}
      </label>
      <Textarea
        id={inputId}
        rows={5}
        maxLength={guidanceMaxLength}
        placeholder={text.placeholder}
        aria-describedby={hintId}
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          if (state !== 'saving') setState('idle')
        }}
      />
      <p id={hintId} className="rc-box-note rc-guidance-hint">
        <span>
          {entry ? `${lastChangeLine(entry, now)} · ` : ''}
          {entry ? text.clearHint : null}
        </span>
        <span className="e-num">
          {interpolate(text.length, {
            count: formatNumber(value.length),
            max: formatNumber(guidanceMaxLength),
          })}
        </span>
      </p>
      <div className="rc-guidance-actions">
        {changed ? (
          <>
            <Button type="submit" variant="primary" size="sm" disabled={state === 'saving'}>
              {text.save}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              disabled={state === 'saving'}
              onClick={() => {
                setValue(saved)
                setState('idle')
              }}
            >
              {text.discard}
            </Button>
          </>
        ) : null}
        <p
          key={savedAt?.getTime() ?? 0}
          className={
            state === 'failed' ? 'rc-error' : state === 'saved' ? 'rc-box-note e-fresh' : 'rc-box-note'
          }
          role="status"
        >
          {state === 'saved' && savedAt
            ? interpolate(text.saved, { time: formatClock(savedAt) })
            : state === 'cleared'
              ? text.cleared
              : state === 'failed'
                ? messages.actionFailed
                : ''}
        </p>
      </div>
    </form>
  )
}

function EditorBones() {
  return (
    <span className="rc-guidance-bones" aria-hidden="true">
      <i className="sk-bone rc-bone-textarea" />
      <i className="sk-bone rc-bone-hint" />
    </span>
  )
}

function ReaderBones() {
  return (
    <span className="rc-guidance-bones" aria-hidden="true">
      <i className="sk-bone rc-bone-text" />
      <i className="sk-bone rc-bone-text" />
      <i className="sk-bone rc-bone-text short" />
      <i className="sk-bone rc-bone-hint" />
    </span>
  )
}

function SettingsSection({
  title,
  titleId,
  lead,
  children,
}: {
  title: string
  titleId?: string
  lead: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rc-settings-row" aria-labelledby={titleId}>
      <div className="rc-settings-lead">
        <h2 id={titleId}>{title}</h2>
        {lead}
      </div>
      <div className="rc-settings-content">{children}</div>
    </section>
  )
}

function GuidanceLead() {
  return (
    <>
      <p>{text.companySub}</p>
      <p className="rc-settings-rule">{text.rule}</p>
    </>
  )
}

export function CompanyGuidanceLoading() {
  return (
    <SettingsSection title={text.title} lead={<GuidanceLead />}>
      <div className="rc-guidance-form" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <span className="rc-guidance-label" aria-hidden="true">
          {text.label}
        </span>
        <EditorBones />
      </div>
    </SettingsSection>
  )
}

export function OpeningGuidanceLoading() {
  return (
    <section className="rc-setup-section rc-guidance">
      <header className="rc-setup-head">
        <h2>{text.title}</h2>
        <p className="rc-setup-sub">{text.openingSub}</p>
      </header>
      <div className="rc-guidance-cols" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-box" aria-hidden="true">
          <span className="rc-box-title">{text.company}</span>
          <ReaderBones />
        </div>
        <div className="rc-box" aria-hidden="true">
          <span className="rc-box-title">{text.opening}</span>
          <EditorBones />
        </div>
      </div>
      <p className="rc-box-note">{text.rule}</p>
    </section>
  )
}

export function CompanyGuidanceView({
  entry,
  canWrite,
  now,
  onSave,
}: {
  entry: GuidanceEntry
  canWrite: boolean
  now: Date
  onSave: (body: string) => Promise<GuidanceEntry>
}) {
  const titleId = useId()
  return (
    <SettingsSection title={text.title} titleId={titleId} lead={<GuidanceLead />}>
      {canWrite ? (
        <GuidanceEditor label={text.label} entry={entry} now={now} onSave={onSave} />
      ) : (
        <>
          <GuidanceReader entry={entry} now={now} />
          <p className="rc-box-note">{text.readOnly}</p>
        </>
      )}
    </SettingsSection>
  )
}

function AccountsSection() {
  const titleId = useId()
  return (
    <SettingsSection
      title={messages.settings.accounts}
      titleId={titleId}
      lead={<p>{messages.settings.accountsSub}</p>}
    >
      <div className="rc-accounts">
        <MailboxSettings />
        <LinkedInSettings />
      </div>
    </SettingsSection>
  )
}

function ApprovalSection() {
  const titleId = useId()
  return (
    <SettingsSection
      title={messages.settings.approval.title}
      titleId={titleId}
      lead={<p>{messages.settings.approval.lead}</p>}
    >
      <ApprovalDeliverySettings />
    </SettingsSection>
  )
}

function MessageApprovalSection() {
  const titleId = useId()
  return (
    <SettingsSection
      title={messages.messageApproval.title}
      titleId={titleId}
      lead={<p>{messages.messageApproval.settingsLead}</p>}
    >
      <StandardApprovalSettings />
    </SettingsSection>
  )
}

function SettingsHeader() {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{messages.settings.title}</span>
      </nav>
      <ExampleDataTag />
    </header>
  )
}

export function SettingsPage() {
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(() => client.getCompanyGuidance(), [client])
  const { state, reload, replace } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(messages.settings.title)
  }, [])

  return (
    <>
      <SettingsHeader />
      <div className="e-body rc-settings">
        <ModelHead
          eyebrow={messages.talentPool.eyebrow}
          title={messages.settings.title}
          summary={messages.settings.summary}
        />
        <MailboxNotice />
        <AccountsSection />
        {canWriteGuidance(session.roles) ? (
          <>
            <ApprovalSection />
            <MessageApprovalSection />
          </>
        ) : null}
        {state.status === 'loading' ? (
          <CompanyGuidanceLoading />
        ) : state.status === 'error' ? (
          <SettingsSection title={text.title} lead={<GuidanceLead />}>
            <p className="rc-error" role="alert">
              {messages.loadError.title}{' '}
              <Button size="sm" variant="quiet" onClick={reload}>
                {messages.loadError.retry}
              </Button>
            </p>
          </SettingsSection>
        ) : (
          <CompanyGuidanceView
            entry={state.data.company}
            canWrite={canWriteGuidance(session.roles)}
            now={new Date()}
            onSave={async (body) => {
              const next = await client.setCompanyGuidance(body)
              replace(next)
              return next.company
            }}
          />
        )}
      </div>
    </>
  )
}

export function SettingsLink() {
  return (
    <ButtonLink to={settingsPath} size="sm">
      <GearSix aria-hidden="true" />
      {messages.settings.action}
    </ButtonLink>
  )
}

export function OpeningGuidanceView({
  company,
  opening,
  canWrite,
  now,
  onSave,
}: {
  company: GuidanceEntry
  opening: GuidanceEntry
  canWrite: boolean
  now: Date
  onSave: (body: string) => Promise<GuidanceEntry>
}) {
  const titleId = useId()
  return (
    <section className="rc-setup-section rc-guidance" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.title}</h2>
        <p className="rc-setup-sub">{text.openingSub}</p>
      </header>
      <div className="rc-guidance-cols">
        <div className="rc-box">
          <h3 className="rc-box-title">{text.company}</h3>
          <GuidanceReader entry={company} now={now} />
          {canWrite ? (
            <Link className="rc-guidance-link" to={settingsPath}>
              {text.changeInSettings}
            </Link>
          ) : null}
        </div>
        <div className="rc-box">
          <h3 className="rc-box-title">{text.opening}</h3>
          {canWrite ? (
            <GuidanceEditor label={text.openingLabel} hideLabel entry={opening} now={now} onSave={onSave} />
          ) : (
            <GuidanceReader entry={opening} now={now} />
          )}
        </div>
      </div>
      <p className="rc-box-note">{canWrite ? text.rule : `${text.rule} ${text.readOnly}`}</p>
    </section>
  )
}

export function OpeningGuidance() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(() => client.getOpeningGuidance(openingId), [client, openingId])
  const { state, reload, replace } = useLoader(load)

  if (state.status === 'loading') return <OpeningGuidanceLoading />
  if (state.status === 'error') {
    return (
      <section className="rc-setup-section">
        <header className="rc-setup-head">
          <h2>{text.title}</h2>
        </header>
        <p className="rc-error" role="alert">
          {messages.loadError.title}{' '}
          <Button size="sm" variant="quiet" onClick={reload}>
            {messages.loadError.retry}
          </Button>
        </p>
      </section>
    )
  }
  return (
    <OpeningGuidanceView
      company={state.data.company}
      opening={state.data.opening}
      canWrite={canWriteGuidance(session.roles)}
      now={new Date()}
      onSave={async (body) => {
        const next = await client.setOpeningGuidance(openingId, body)
        replace(next)
        return next.opening
      }}
    />
  )
}
