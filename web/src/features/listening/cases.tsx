import { CaretRight, DownloadSimple, LockKey, MagnifyingGlass, SpeakerHigh } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { openFor } from '../../../../src/e2e/index.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { ListeningRequestError } from './api.js'
import { openCaseAudio } from './audio.js'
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

type AudioState =
  | { kind: 'idle' }
  | { kind: 'opening' }
  | { kind: 'ready'; url: string; contentType: string }
  | { kind: 'unshared' }
  | { kind: 'failed' }

const audioText = text.page.audio

const audioFileName = (contentType: string) =>
  `audio.${contentType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin'}`

export function CaseAudio({
  caseId,
  audio,
  session,
}: {
  caseId: string
  audio: { size: number; contentType: string }
  session: VaultSession | null
}) {
  const [state, setState] = useState<AudioState>({ kind: 'idle' })
  const url = state.kind === 'ready' ? state.url : null
  useEffect(() => {
    if (!session) setState({ kind: 'idle' })
  }, [session])
  useEffect(() => {
    if (!url) return
    return () => URL.revokeObjectURL(url)
  }, [url])
  const listen = useCallback(async () => {
    if (!session || state.kind === 'opening') return
    setState({ kind: 'opening' })
    try {
      const opened = await openCaseAudio(caseId, session)
      if (opened.kind === 'unshared') {
        setState({ kind: 'unshared' })
        return
      }
      const blob = new Blob([opened.bytes as BlobPart], { type: opened.contentType })
      setState({ kind: 'ready', url: URL.createObjectURL(blob), contentType: opened.contentType })
    } catch {
      setState({ kind: 'failed' })
    }
  }, [caseId, session, state.kind])
  return (
    <section className="e-card ls-card" aria-labelledby="ls-audio-title">
      <h2 id="ls-audio-title" className="ls-card-title">
        {audioText.title}
      </h2>
      <div className="ls-audio">
        <span className="ls-audio-meta">
          {interpolate(audioText.sizeLine, { size: Math.max(1, Math.round(audio.size / (1024 * 1024))) })}
        </span>
        {!session ? (
          <p className="e-muted ls-none">
            <LockKey aria-hidden="true" /> {audioText.lockedHint}
          </p>
        ) : state.kind === 'ready' ? (
          <>
            {/* biome-ignore lint/a11y/useMediaCaption: the recording is a meeting audio with no captions */}
            <audio className="ls-audio-player" controls src={state.url} aria-label={audioText.label} />
            <a className="e-btn e-btn-default" href={state.url} download={audioFileName(state.contentType)}>
              <DownloadSimple aria-hidden="true" />
              {audioText.download}
            </a>
          </>
        ) : state.kind === 'unshared' ? (
          <p className="e-muted ls-none">{audioText.notShared}</p>
        ) : (
          <>
            <Button variant="primary" onClick={listen} aria-busy={state.kind === 'opening'}>
              <SpeakerHigh aria-hidden="true" />
              {state.kind === 'opening' ? audioText.opening : audioText.listen}
            </Button>
            {state.kind === 'failed' ? (
              <p className="e-muted ls-none" role="alert">
                {audioText.failed}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}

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
              recoveryReady={Boolean(data.recovery?.key)}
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
          {value.audio ? <CaseAudio caseId={caseId} audio={value.audio} session={session} /> : null}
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
