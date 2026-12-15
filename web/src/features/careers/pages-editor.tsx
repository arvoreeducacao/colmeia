import { ClockCounterClockwise, Desktop, DeviceMobile, WarningCircle } from '@phosphor-icons/react'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import {
  type PageKey,
  type PageSource,
  pageKeySchema,
  pageKinds,
} from '../../../../src/careers/pages/types.js'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { LoadError, Loading } from '../recruiting/recruiting-context.js'
import { useLoader } from '../recruiting/use-loader.js'
import { messages } from './messages.js'
import { PageFrame } from './page-frame.js'
import { pageTemplates, renderPageDocument } from './page-templates.js'
import {
  type CleanSource,
  type PageDetail,
  type PagesClient,
  type PagesList,
  type PagesSource,
  pagesSource,
} from './pages-client.js'

const text = messages.pages

const PagesContext = createContext<PagesSource>(
  pagesSource(import.meta.env.VITE_CAREERS_API, import.meta.env.DEV),
)

export function PagesProvider({ source, children }: { source: PagesSource; children: ReactNode }) {
  return <PagesContext.Provider value={source}>{children}</PagesContext.Provider>
}

export type EditorTab = 'html' | 'css' | 'data'
export type CleanedFor = { input: PageSource; result: CleanSource }
export type Device = 'desktop' | 'mobile'
export type EditorStatus =
  | { kind: 'starter' }
  | { kind: 'unsaved' }
  | { kind: 'saved' | 'publishedNow' | 'opened'; version: number }
  | null

export const editorTabs: readonly EditorTab[] = ['html', 'css', 'data']

export function sameSource(a: PageSource | null, b: PageSource | null): boolean {
  return a !== null && b !== null && a.html === b.html && a.css === b.css
}

export function pageState(summary: PagesList['pages'][number]): string {
  if (summary.publishedVersion !== null)
    return interpolate(text.state.published, { version: summary.publishedVersion })
  if (summary.latestVersion !== null) return interpolate(text.state.draft, { version: summary.latestVersion })
  return text.state.empty
}

export function pageAddress(page: PageKey): string {
  if (page === 'careers') return '/careers'
  if (page === 'opening') return '/careers/sdr-junior'
  return text.messageAddress
}

export function statusText(status: EditorStatus): string | null {
  if (!status) return null
  if (status.kind === 'starter') return text.status.starter
  if (status.kind === 'unsaved') return text.status.unsaved
  return interpolate(text.status[status.kind], { version: status.version })
}

export function sampleFields(page: PageKey): { name: string; value: string }[] {
  return Object.entries(pageTemplates[page].sample).map(([name, value]) => ({
    name,
    value: Array.isArray(value)
      ? interpolate(text.dataList, { count: value.length })
      : value === null
        ? '—'
        : String(value),
  }))
}

function PagesNav({ pages, active }: { pages: PagesList['pages']; active: PageKey }) {
  const groups = (['public', 'message'] as const).map((kind) => ({
    kind,
    pages: pages.filter((page) => page.kind === kind),
  }))
  return (
    <nav className="pg-list" aria-label={text.listLabel}>
      {groups.map((group) => (
        <div key={group.kind} className="pg-group">
          <h2 className="pg-group-title">{text.groups[group.kind]}</h2>
          <ul>
            {group.pages.map((page) => (
              <li key={page.page}>
                <Link
                  to={`/pages/${page.page}`}
                  className={page.page === active ? 'pg-link on' : 'pg-link'}
                  aria-current={page.page === active ? 'page' : undefined}
                >
                  <span className="pg-link-name">{text.names[page.page]}</span>
                  <span className="pg-link-state">{pageState(page)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function VersionsPanel({
  detail,
  busy,
  onOpen,
}: {
  detail: PageDetail
  busy: boolean
  onOpen: (version: number) => void
}) {
  if (detail.versions.length === 0) return <p className="pg-versions e-muted">{text.noVersions}</p>
  return (
    <ul className="pg-versions">
      {detail.versions.map((version) => (
        <li key={version.number} className="pg-version">
          <span>
            {interpolate(text.versionBy, {
              version: version.number,
              name: version.createdBy.name ?? text.someone,
              date: formatCalendarDate(version.createdAt.slice(0, 10)),
            })}
          </span>
          {version.published ? <span className="e-chip">{text.publishedTag}</span> : null}
          <Button variant="quiet" disabled={busy} onClick={() => onOpen(version.number)}>
            {text.openVersion}
          </Button>
        </li>
      ))}
    </ul>
  )
}

export type EditorInitial = {
  source: PageSource
  base: PageSource | null
  baseVersion: number | null
  tab?: EditorTab
  device?: Device
  showVersions?: boolean
  confirming?: boolean
  cleaned?: CleanedFor | null
  syntaxError?: boolean
  failure?: string | null
}

export function PageEditor({
  page,
  pages,
  detail,
  initial,
  example,
  client,
  onChanged,
}: {
  page: PageKey
  pages: PagesList
  detail: PageDetail
  initial: EditorInitial
  example: boolean
  client: PagesClient
  onChanged: () => void
}) {
  const [source, setSource] = useState(initial.source)
  const [base, setBase] = useState(initial.base)
  const [baseVersion, setBaseVersion] = useState(initial.baseVersion)
  const [tab, setTab] = useState<EditorTab>(initial.tab ?? 'html')
  const [device, setDevice] = useState<Device>(initial.device ?? 'desktop')
  const [showVersions, setShowVersions] = useState(initial.showVersions ?? false)
  const [confirming, setConfirming] = useState(initial.confirming ?? false)
  const [cleaned, setCleaned] = useState<CleanedFor | null>(initial.cleaned ?? null)
  const [syntaxError, setSyntaxError] = useState(initial.syntaxError ?? false)
  const [failure, setFailure] = useState<string | null>(initial.failure ?? null)
  const [status, setStatus] = useState<EditorStatus>(base ? null : { kind: 'starter' })
  const [busy, setBusy] = useState(false)
  const tabsId = useId()
  const dirty = !sameSource(source, base)
  const name = text.names[page]
  const kind = pageKinds[page]

  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      client.clean(source).then(
        (result) => {
          if (!current) return
          setCleaned({ input: source, result })
          setSyntaxError(false)
        },
        (error: unknown) => {
          if (current && error instanceof ApiError && error.status === 422) setSyntaxError(true)
        },
      )
    }, 400)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [client, source])

  const upToDate = cleaned !== null && sameSource(cleaned.input, source)
  const preview = upToDate && cleaned ? cleaned.result : source
  const document = renderPageDocument(preview, pageTemplates[page].sample, name)

  const edit = (patch: Partial<PageSource>) => {
    setSource((previous) => ({ ...previous, ...patch }))
    setStatus({ kind: 'unsaved' })
    setConfirming(false)
  }

  const save = async (): Promise<number | null> => {
    const saved = await client.save(page, source)
    const next = { html: saved.version.html, css: saved.version.css }
    setSource(next)
    setBase(next)
    setBaseVersion(saved.version.number)
    setCleaned({ input: next, result: { ...next, removed: saved.removed } })
    return saved.version.number
  }

  const run = async (action: () => Promise<void>, failed: string) => {
    setBusy(true)
    setFailure(null)
    try {
      await action()
      onChanged()
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) setSyntaxError(true)
      setFailure(failed)
    } finally {
      setBusy(false)
    }
  }

  const onSave = () =>
    run(async () => {
      const number = await save()
      if (number !== null) setStatus({ kind: 'saved', version: number })
    }, text.errors.save)

  const onPublish = () =>
    run(async () => {
      const number = dirty || baseVersion === null ? await save() : baseVersion
      if (number === null) return
      await client.publish(page, number)
      setConfirming(false)
      setStatus({ kind: 'publishedNow', version: number })
    }, text.errors.publish)

  const onOpen = (number: number) =>
    run(async () => {
      const version = await client.version(page, number)
      const next = { html: version.html, css: version.css }
      setSource(next)
      setBase(next)
      setBaseVersion(version.number)
      setStatus({ kind: 'opened', version: version.number })
    }, text.errors.open)

  const publishVersion = dirty || baseVersion === null ? (detail.versions[0]?.number ?? 0) + 1 : baseVersion
  const removed = cleaned?.result.removed ?? []
  const currentStatus = statusText(status)

  return (
    <div className="pg">
      <PageHeader
        title={name}
        meta={`${text.title} · ${text.kinds[kind]}`}
        actions={
          <>
            {example ? <span className="e-chip">{messages.exampleData}</span> : null}
            <Button
              variant="quiet"
              aria-pressed={showVersions}
              onClick={() => setShowVersions((open) => !open)}
            >
              <ClockCounterClockwise aria-hidden="true" /> {text.versions}
            </Button>
            <Button disabled={busy || !dirty} onClick={onSave}>
              {text.save}
            </Button>
            <Button variant="primary" disabled={busy || syntaxError} onClick={() => setConfirming(true)}>
              {text.publish}
            </Button>
          </>
        }
      />
      {confirming ? (
        <fieldset className="rc-confirm rc-confirm-bar">
          <legend className="rc-confirm-text">
            {interpolate(text.confirmPublish[kind], { version: publishVersion, address: pageAddress(page) })}
          </legend>
          <Button variant="primary" disabled={busy} onClick={onPublish}>
            {text.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setConfirming(false)}>
            {text.cancel}
          </Button>
        </fieldset>
      ) : null}
      {!pages.persistent && !example ? (
        <p className="pg-banner" role="note">
          <WarningCircle aria-hidden="true" /> {text.notPersistent}
        </p>
      ) : null}
      <div className="pg-body">
        <PagesNav pages={pages.pages} active={page} />
        <section className="pg-editor" aria-labelledby={`${tabsId}-legend`}>
          {showVersions ? <VersionsPanel detail={detail} busy={busy} onOpen={onOpen} /> : null}
          <fieldset className="pg-tabs">
            <legend id={`${tabsId}-legend`} className="e-visually-hidden">
              {text.tabsLabel}
            </legend>
            {editorTabs.map((id) => (
              <button
                key={id}
                type="button"
                className={id === tab ? 'pg-tab on' : 'pg-tab'}
                aria-pressed={id === tab}
                onClick={() => setTab(id)}
              >
                {text.tabs[id]}
              </button>
            ))}
          </fieldset>
          {tab === 'html' ? (
            <textarea
              className="pg-code"
              aria-label={text.htmlLabel}
              spellCheck={false}
              value={source.html}
              onChange={(event) => edit({ html: event.target.value })}
            />
          ) : tab === 'css' ? (
            <textarea
              className="pg-code"
              aria-label={text.cssLabel}
              spellCheck={false}
              value={source.css}
              onChange={(event) => edit({ css: event.target.value })}
            />
          ) : (
            <div className="pg-data">
              <p className="pg-data-hint">{text.dataHint}</p>
              <dl className="pg-fields">
                {sampleFields(page).map((field) => (
                  <div key={field.name} className="pg-field">
                    <dt>
                      <code>{`{{${field.name}}}`}</code>
                    </dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          <div className="pg-foot" aria-live="polite">
            {failure ? (
              <p className="pg-error" role="alert">
                {failure}
              </p>
            ) : null}
            {syntaxError ? <p className="pg-error">{text.syntaxError}</p> : null}
            {removed.length > 0 ? (
              <div className="pg-removed">
                <p className="pg-removed-title">{text.removedTitle}</p>
                <ul>
                  {removed.map((code) => (
                    <li key={code}>{text.removed[code]}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {currentStatus ? <p className="pg-status e-muted">{currentStatus}</p> : null}
          </div>
        </section>
        <section className="pg-preview" aria-label={text.preview}>
          <div className="pg-preview-bar">
            <span className="pg-address">{pageAddress(page)}</span>
            <fieldset className="pg-devices">
              <legend className="e-visually-hidden">{text.devices.label}</legend>
              <button
                type="button"
                className={device === 'desktop' ? 'pg-device on' : 'pg-device'}
                aria-pressed={device === 'desktop'}
                aria-label={text.devices.desktop}
                onClick={() => setDevice('desktop')}
              >
                <Desktop aria-hidden="true" />
              </button>
              <button
                type="button"
                className={device === 'mobile' ? 'pg-device on' : 'pg-device'}
                aria-pressed={device === 'mobile'}
                aria-label={text.devices.mobile}
                onClick={() => setDevice('mobile')}
              >
                <DeviceMobile aria-hidden="true" />
              </button>
            </fieldset>
          </div>
          <div className={device === 'mobile' ? 'pg-stage mobile' : 'pg-stage'}>
            {document ? (
              <PageFrame
                className="pg-frame"
                document={document}
                title={interpolate(text.previewTitle, { name })}
              />
            ) : (
              <p className="pg-error">{text.syntaxError}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

async function loadEditor(client: PagesClient, page: PageKey) {
  const [pages, detail] = await Promise.all([client.list(), client.detail(page)])
  const latest = detail.versions[0]
  const version = latest ? await client.version(page, latest.number) : null
  const initial: EditorInitial = version
    ? {
        source: { html: version.html, css: version.css },
        base: { html: version.html, css: version.css },
        baseVersion: version.number,
      }
    : { source: pageTemplates[page].starter, base: null, baseVersion: null }
  return { pages, detail, initial }
}

export function PagesEditorPage() {
  const params = useParams()
  const parsed = pageKeySchema.safeParse(params.page ?? 'careers')
  const page: PageKey | null = parsed.success ? parsed.data : null
  const { client, example } = useContext(PagesContext)
  const load = useCallback(
    () => (page ? loadEditor(client, page) : Promise.reject(new ApiError(404, '/pages'))),
    [client, page],
  )
  const { state, reload } = useLoader(load)
  const [lists, setLists] = useState<{ pages: PagesList; detail: PageDetail } | null>(null)
  const refresh = useCallback(async () => {
    if (!page) return
    const [pages, detail] = await Promise.all([client.list(), client.detail(page)])
    setLists({ pages, detail })
  }, [client, page])
  const fresh = lists && lists.detail.page === page ? lists : null

  if (!page) {
    return (
      <div className="pg">
        <PageHeader title={text.title} />
        <div className="e-body">
          <EmptyState icon={WarningCircle} title={text.notFound} text={text.notFoundText} />
        </div>
      </div>
    )
  }
  if (state.status === 'loading' || (state.status === 'ready' && state.data.detail.page !== page)) {
    return <Loading shape="detail" />
  }
  if (state.status === 'error') return <LoadError onRetry={reload} />
  return (
    <PageEditor
      key={page}
      page={page}
      pages={fresh?.pages ?? state.data.pages}
      detail={fresh?.detail ?? state.data.detail}
      initial={state.data.initial}
      example={example}
      client={client}
      onChanged={() => {
        refresh().catch(() => undefined)
      }}
    />
  )
}
