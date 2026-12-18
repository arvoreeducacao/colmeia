import { WarningCircle, X } from '@phosphor-icons/react'
import { useEffect, useId, useState } from 'react'
import { openFor } from '../../../../src/e2e/index.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Select } from '../../ui/select.js'
import { clock } from '../leadership/view.js'
import {
  addInvolved,
  type ContextFinding,
  type ContextSearch,
  ListeningRequestError,
  loadPeopleChoices,
  type PersonBrief,
  removeInvolved,
  searchContext,
} from './api.js'
import { listeningMessages } from './messages.js'
import { useVaultSession, type VaultSession } from './vault-session.js'
import { timeZone } from './view.js'

const t = listeningMessages.involved
const c = listeningMessages.context

export type FindingItem = { category: string; quote: string; reason: string }

export type FindingState =
  | { kind: 'shown'; items: FindingItem[] }
  | { kind: 'locked' }
  | { kind: 'no_key' }
  | { kind: 'not_shared' }
  | { kind: 'unreadable' }
  | { kind: 'missing' }

export function itemsOf(text: string, personId: string): FindingItem[] | null {
  try {
    const parsed = JSON.parse(text) as {
      findings?: { speakerId?: string | null; category: string; quote: string; reason: string }[]
    }
    const own = (parsed.findings ?? []).filter((item) => item.speakerId === personId)
    return own.length > 0 ? own.map(({ category, quote, reason }) => ({ category, quote, reason })) : null
  } catch {
    return null
  }
}

export function findingState(
  finding: ContextFinding,
  unlocked: boolean,
  opened: FindingItem[] | 'failed' | null,
): FindingState {
  const sealed = finding.sealed
  if (sealed.keyId === null) return { kind: 'no_key' }
  if (!unlocked) return { kind: 'locked' }
  if (!sealed.envelope) return { kind: 'not_shared' }
  if (opened === 'failed') return { kind: 'unreadable' }
  return opened ? { kind: 'shown', items: opened } : { kind: 'missing' }
}

export async function openFinding(
  finding: ContextFinding,
  personId: string,
  session: Pick<VaultSession, 'keyId' | 'privateKey'>,
): Promise<FindingItem[] | 'failed'> {
  const sealed = finding.sealed
  if (!sealed.envelope) return 'failed'
  try {
    const text = await openFor(
      sealed.ciphertext,
      sealed.envelope,
      sealed.subject,
      { kind: 'recipient', id: session.keyId },
      session.privateKey,
    )
    return itemsOf(text, personId) ?? 'failed'
  } catch {
    return 'failed'
  }
}

function useOpenedFindings(
  findings: readonly ContextFinding[],
  personId: string,
  session: VaultSession | null,
): Map<string, FindingItem[] | 'failed'> {
  const [opened, setOpened] = useState<Map<string, FindingItem[] | 'failed'>>(new Map())
  useEffect(() => {
    setOpened(new Map())
    if (!session) return
    let current = true
    for (const finding of findings) {
      if (!finding.sealed.envelope) continue
      openFinding(finding, personId, session).then((value) => {
        if (current) setOpened((known) => new Map(known).set(finding.id, value))
      })
    }
    return () => {
      current = false
    }
  }, [findings, personId, session])
  return opened
}

const noteText: Record<Exclude<FindingState['kind'], 'shown'>, string> = {
  locked: c.locked,
  no_key: c.noKey,
  not_shared: c.notShared,
  unreadable: c.unreadable,
  missing: c.missing,
}

const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))

export function FindingBlock({ finding, state }: { finding: ContextFinding; state: FindingState }) {
  return (
    <li className="ls-finding">
      <p className="ls-finding-head">
        <b>{c.kind[finding.kind]}</b>
        <span className="e-muted">
          {formatCalendarDate(dayOf(finding.heldAt))}
          {finding.atSecond === null ? '' : ` · ${interpolate(c.at, { time: clock(finding.atSecond) })}`}
        </span>
      </p>
      {state.kind === 'shown' ? (
        state.items.map((item) => (
          <div key={`${item.category}-${item.quote}`} className="ls-finding-item">
            <Chip>{c.categories[item.category] ?? item.category}</Chip>
            <blockquote className="ls-finding-quote">{item.quote}</blockquote>
            <p className="ls-finding-reason">{interpolate(c.reason, { reason: item.reason })}</p>
          </div>
        ))
      ) : (
        <p className="ls-side-hint">{noteText[state.kind]}</p>
      )}
      {finding.link ? (
        <a className="ls-finding-link" href={finding.link} target="_blank" rel="noreferrer noopener">
          {finding.kind === 'meeting' ? c.openRecording : c.openConversation}
        </a>
      ) : null}
    </li>
  )
}

export function PersonContext({
  search,
  result,
  onAnother,
  session,
}: {
  search: ContextSearch
  result: ContextSearch['results'][number]
  onAnother: () => void
  session: VaultSession | null
}) {
  const titleId = useId()
  const opened = useOpenedFindings(result.findings, result.person.id, session)
  const footer = search.searchedBy
    ? interpolate(c.footer, {
        name: search.searchedBy.name,
        date: formatCalendarDate(dayOf(search.searchedAt)),
      })
    : interpolate(c.footerAnonymous, { date: formatCalendarDate(dayOf(search.searchedAt)) })
  return (
    <section className="e-card ls-card ls-side-box ls-context" aria-labelledby={titleId}>
      <h2 id={titleId} className="ls-context-title">
        {interpolate(c.title, { name: result.person.name })}
      </h2>
      {result.findings.length === 0 ? (
        <div className="ls-context-empty">
          <b>{interpolate(c.empty.title, { days: search.days })}</b>
          <p>{c.empty.text}</p>
          <button type="button" className="ls-context-another" onClick={onAnother}>
            {c.empty.another}
          </button>
        </div>
      ) : (
        <>
          <p className="ls-side-hint">
            {interpolate(plural(result.findings.length, c.count), { days: search.days })}
          </p>
          <ul className="ls-findings">
            {result.findings.map((finding) => (
              <FindingBlock
                key={finding.id}
                finding={finding}
                state={findingState(finding, session !== null, opened.get(finding.id) ?? null)}
              />
            ))}
          </ul>
        </>
      )}
      <p className="ls-side-hint ls-context-footer">{footer}</p>
    </section>
  )
}

type InvolvedProblem = 'add' | 'remove' | 'search' | 'forbidden' | null

export function InvolvedBox({ reportId, initial }: { reportId: string; initial: readonly PersonBrief[] }) {
  const titleId = useId()
  const pickerId = useId()
  const session = useVaultSession()
  const [involved, setInvolved] = useState<readonly PersonBrief[]>(initial)
  const [choices, setChoices] = useState<readonly PersonBrief[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<InvolvedProblem>(null)
  const [found, setFound] = useState<ContextSearch | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadPeopleChoices(controller.signal).then(setChoices, () => undefined)
    return () => controller.abort()
  }, [])
  const fail = (error: unknown, fallback: Exclude<InvolvedProblem, null | 'forbidden'>) =>
    setProblem(error instanceof ListeningRequestError && error.status === 403 ? 'forbidden' : fallback)
  const add = async (personId: string) => {
    setProblem(null)
    try {
      setInvolved((await addInvolved(reportId, personId)).involved)
      setFound(null)
    } catch (error) {
      fail(error, 'add')
    }
  }
  const remove = async (personId: string) => {
    setProblem(null)
    try {
      setInvolved((await removeInvolved(reportId, personId)).involved)
      setFound(null)
    } catch (error) {
      fail(error, 'remove')
    }
  }
  const search = async () => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      setFound(await searchContext(reportId))
    } catch (error) {
      fail(error, 'search')
    } finally {
      setBusy(false)
    }
  }
  const taken = new Set(involved.map((person) => person.id))
  const options = choices
    .filter((person) => !taken.has(person.id))
    .map((person) => ({ value: person.id, label: person.name }))
  const focusPicker = () => document.getElementById(pickerId)?.focus()
  const message =
    problem === 'add'
      ? t.addFailed
      : problem === 'remove'
        ? t.removeFailed
        : problem === 'search'
          ? t.searchFailed
          : problem === 'forbidden'
            ? t.forbidden
            : null
  return (
    <>
      <section className="e-card ls-card ls-side-box" aria-labelledby={titleId}>
        <h2 id={titleId} className="ls-side-title">
          {t.title}
          <HelpTip label={t.title} text={t.help} align="end" />
        </h2>
        {involved.length === 0 ? (
          <p className="ls-side-hint">{t.none}</p>
        ) : (
          <ul className="ls-involved" aria-label={t.list}>
            {involved.map((person) => (
              <li key={person.id}>
                <b>{person.name}</b>
                <button
                  type="button"
                  className="ls-involved-remove"
                  aria-label={interpolate(t.remove, { name: person.name })}
                  onClick={() => void remove(person.id)}
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Select
          id={pickerId}
          className="ls-involved-select"
          label={t.addLabel}
          hideLabel
          placeholder={t.addPlaceholder}
          options={options}
          value={null}
          searchable
          size="sm"
          onChange={(personId) => void add(personId)}
        />
        {involved.length > 0 ? (
          <>
            <Button variant="primary" onClick={() => void search()}>
              {busy ? t.searching : t.search}
            </Button>
            <p className="ls-side-hint">{t.note}</p>
          </>
        ) : null}
        {message ? (
          <p className="ls-problem" role="alert">
            <WarningCircle aria-hidden="true" />
            {message}
          </p>
        ) : null}
      </section>
      {found
        ? found.results.map((result) => (
            <PersonContext
              key={result.person.id}
              search={found}
              result={result}
              onAnother={focusPicker}
              session={session}
            />
          ))
        : null}
    </>
  )
}
