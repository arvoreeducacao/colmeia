import { CaretRight, LockKey, MagnifyingGlass } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { openFor } from '../../../../src/e2e/index.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { ListeningRequestError } from './api.js'
import { loadCase, loadCases } from './e2e-api.js'
import { listeningMessages } from './messages.js'
import { useVaultData } from './use-vault.js'
import { useVaultSession, type VaultSession } from './vault-session.js'
import { UnlockedBar, VaultGate } from './vault-ui.js'

const text = listeningMessages.cases
const vault = listeningMessages.vault

export type CaseRow = { id: string; openedOn: string; source: string | null }

export function CasesTable({ cases, unlocked }: { cases: readonly CaseRow[]; unlocked: boolean }) {
  return (
    <section className="ls-cases" aria-labelledby="ls-cases-title">
      <h2 id="ls-cases-title" className="ls-section-title">
        {text.title}
        <span className="ls-section-count">{plural(cases.length, text.count)}</span>
        <HelpTip label={text.title} text={text.help} align="end" />
      </h2>
      <div className="ls-table-wrap">
        <table className="e-tbl ls-table ls-cases-table">
          <caption className="e-visually-hidden">{text.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{text.columns.source}</th>
              <th scope="col">{text.columns.opened}</th>
              <th scope="col">
                <span className="e-visually-hidden">{vault.gate.reportTitle}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cases.map((item) => (
              <tr key={item.id}>
                <td>
                  {unlocked ? (
                    <Link className="ls-case-link" to={`/listening/cases/${encodeURIComponent(item.id)}`}>
                      {item.source ?? text.noSource}
                    </Link>
                  ) : (
                    (item.source ?? text.noSource)
                  )}
                </td>
                <td className="e-num">{formatCalendarDate(item.openedOn)}</td>
                <td className="e-muted ls-case-lock">
                  {unlocked ? null : (
                    <>
                      <LockKey aria-hidden="true" />
                      {text.locked}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const loadCaseRows = () => loadCases()

export function CasesSection({ unlocked }: { unlocked: boolean }) {
  const resource = useResource(loadCaseRows)
  if (resource.status === 'loading') return null
  if (resource.status === 'error' || resource.data.length === 0) return null
  return <CasesTable cases={resource.data} unlocked={unlocked} />
}

type Opened = { kind: 'text'; text: string } | { kind: 'unshared' } | { kind: 'failed' }

async function openCase(
  detail: { subject: Parameters<typeof openFor>[2]; ciphertext: string; envelope: string | null },
  session: VaultSession,
): Promise<Opened> {
  if (!detail.envelope) return { kind: 'unshared' }
  try {
    return {
      kind: 'text',
      text: await openFor(
        detail.ciphertext,
        detail.envelope,
        detail.subject,
        { kind: 'recipient', id: session.keyId },
        session.privateKey,
      ),
    }
  } catch {
    return { kind: 'failed' }
  }
}

const statusOf = (error: unknown) => (error instanceof ListeningRequestError ? error.status : null)

function CaseScreen({ caseId }: { caseId: string }) {
  const session = useVaultSession()
  const { person } = useSession()
  const load = useCallback(() => loadCase(caseId), [caseId])
  const detail = useResource(load)
  const { resource: vaultData, reload } = useVaultData()
  const [opened, setOpened] = useState<Opened | null>(null)
  const detailData = detail.status === 'ready' ? detail.data : null
  useEffect(() => {
    if (!detailData || !session) {
      setOpened(null)
      return
    }
    let current = true
    openCase(detailData, session).then((value) => {
      if (current) setOpened(value)
    })
    return () => {
      current = false
    }
  }, [detailData, session])
  const data = vaultData.status === 'ready' ? vaultData.data : null
  const status = detail.status === 'error' ? statusOf(detail.error) : null
  if (status === 404)
    return (
      <EmptyState
        icon={MagnifyingGlass}
        title={text.page.notFound.title}
        text={text.page.notFound.text}
        action={<ButtonLink to="/listening">{text.page.back}</ButtonLink>}
      />
    )
  if (status === 403)
    return (
      <EmptyState
        icon={LockKey}
        title={listeningMessages.report.forbidden.title}
        text={listeningMessages.report.forbidden.text}
      />
    )
  return (
    <ResourceView resource={detail} loading={text.page.loading} shape="detail" error={text.failure}>
      {(value) => (
        <div className="ls-case-layout">
          {session ? (
            <UnlockedBar session={session} />
          ) : data?.status ? (
            <VaultGate
              status={data.status}
              holder={data.recovery?.holder ?? null}
              person={{ id: person.id, name: person.name }}
              onChanged={reload}
            />
          ) : null}
          <section className="e-card ls-card ls-report" aria-labelledby="ls-case-title">
            <h2 id="ls-case-title" className="ls-card-title">
              {text.page.textTitle}
            </h2>
            <p className="ls-report-meta">
              {interpolate(text.page.openedLine, { date: formatCalendarDate(value.openedOn, 'long') })}
              <span aria-hidden="true"> · </span>
              {value.source ?? text.noSource}
            </p>
            {!session ? (
              <p className="ls-report-text e-muted">{text.page.locked}</p>
            ) : opened?.kind === 'text' ? (
              <p className="ls-report-text">{opened.text}</p>
            ) : opened?.kind === 'unshared' ? (
              <p className="ls-report-text e-muted">{vault.gate.notShared}</p>
            ) : opened?.kind === 'failed' ? (
              <p className="ls-report-text e-muted">{vault.gate.cannotOpen}</p>
            ) : null}
          </section>
        </div>
      )}
    </ResourceView>
  )
}

export function CasePage() {
  const { caseId = '' } = useParams()
  const title = text.page.title
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <>
      <header className="e-top">
        <nav aria-label={text.page.crumb} className="ls-crumb">
          <Link className="ls-crumb-link" to="/listening">
            {text.page.crumb}
          </Link>
          <CaretRight aria-hidden="true" />
          <h1 aria-current="page">{title}</h1>
        </nav>
      </header>
      <div className="e-body ls-body">
        <CaseScreen key={caseId} caseId={caseId} />
      </div>
    </>
  )
}
