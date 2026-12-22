import './share.css'
import { ArrowSquareOut, CaretRight, LockKey, PencilSimple } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useId } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { CopyButton } from '../../ui/copy-button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.js'
import { type ShareChannel, shareChannels } from '../careers/application-source.js'
import type { OpeningSources, OpeningTextDetail } from './api/schemas.js'
import { messages } from './messages.js'
import { openingTextPath } from './opening-text-page.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { canReviewRejections } from './rejections-page.js'
import { channelUrl, shareText } from './share-text.js'
import { useLoader } from './use-loader.js'

const text = messages.share

export const sharePath = (openingId: string) => `/openings/${openingId}/share`

const originLabels: Record<string, string> = { ...text.channels, ...text.origins.labels }

function Top({
  openingId,
  title,
  children,
}: {
  openingId: string
  title: string | null
  children?: ReactNode
}) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {title ? (
          <Link className="rc-crumb-link" to={`/openings/${openingId}`}>
            {title}
          </Link>
        ) : (
          <i className="sk-bone rc-bone-crumb" aria-hidden="true" />
        )}
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{text.crumb}</span>
      </nav>
      <ExampleDataTag />
      {children ? <div className="e-top-actions">{children}</div> : null}
    </header>
  )
}

function Channel({
  channel,
  draft,
  slug,
  origin,
}: {
  channel: ShareChannel
  draft: NonNullable<OpeningTextDetail['draft']>
  slug: string
  origin: string
}) {
  const share = shareText(channel, draft, slug, origin)
  const url = channelUrl(channel, share.plain)
  return (
    <TabsContent value={channel}>
      <div className="rc-share-actions">
        <CopyButton
          variant="primary"
          value={share.plain}
          label={text.copyText}
          copiedLabel={text.copied}
          failedLabel={text.copyFailed}
        />
        <CopyButton
          value={share.link}
          label={text.copyLink}
          copiedLabel={text.copied}
          failedLabel={text.copyFailed}
        />
        {url ? (
          <a className="e-btn e-btn-default" href={url} target="_blank" rel="noreferrer">
            <ArrowSquareOut aria-hidden="true" />
            {interpolate(text.open, { channel: text.channels[channel] })}
          </a>
        ) : null}
      </div>
      <article className="rc-share-text">
        <h2>{share.title}</h2>
        <p>{share.summary}</p>
        {share.lists.map((list) => (
          <section key={list.heading}>
            <h3>{list.heading}</h3>
            <ul>
              {list.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
        <p>{share.facts}</p>
        <p className="rc-share-apply">{share.apply}</p>
      </article>
    </TabsContent>
  )
}

function Origins({ origins }: { origins: OpeningSources | null }) {
  const id = useId()
  return (
    <aside className="rc-share-origins" aria-labelledby={id}>
      <h2 id={id}>{text.origins.title}</h2>
      {origins === null ? (
        <p>{text.origins.failed}</p>
      ) : (
        <>
          {origins.sources.length > 0 ? (
            <dl>
              {origins.sources.map(({ source, count }) => (
                <div key={source}>
                  <dt>{originLabels[source] ?? text.origins.labels.other}</dt>
                  <dd>{count.toLocaleString('pt-BR')}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p>{plural(origins.total, text.origins.total)}</p>
        </>
      )}
    </aside>
  )
}

export function ShareView({
  opening,
  draft,
  slug,
  origins,
  origin,
}: {
  opening: OpeningTextDetail
  draft: NonNullable<OpeningTextDetail['draft']>
  slug: string
  origins: OpeningSources | null
  origin: string
}) {
  return (
    <>
      <Top openingId={opening.id} title={opening.title}>
        <ButtonLink to={openingTextPath(opening.id)}>
          <PencilSimple aria-hidden="true" />
          {messages.opening.editText}
        </ButtonLink>
      </Top>
      <div className="rc-share">
        <div className="rc-share-main">
          <h1 className="e-h1">{text.title}</h1>
          <p className="rc-share-intro">{text.intro}</p>
          <Tabs defaultValue={shareChannels[0]}>
            <TabsList aria-label={text.channelsLabel}>
              {shareChannels.map((channel) => (
                <TabsTrigger key={channel} value={channel}>
                  {text.channels[channel]}
                </TabsTrigger>
              ))}
            </TabsList>
            {shareChannels.map((channel) => (
              <Channel key={channel} channel={channel} draft={draft} slug={slug} origin={origin} />
            ))}
          </Tabs>
        </div>
        <Origins origins={origins} />
      </div>
    </>
  )
}

const loadingLines = ['first', 'second', 'third', 'fourth'] as const

function ShareLoading({ openingId }: { openingId: string }) {
  return (
    <>
      <Top openingId={openingId} title={null} />
      <div className="rc-share" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-share-main">
          <h1 className="e-h1">{text.title}</h1>
          <p className="rc-share-intro">{text.intro}</p>
          <div className="rc-share-loading" aria-hidden="true">
            {loadingLines.map((line) => (
              <i key={line} className="sk-bone" />
            ))}
          </div>
        </div>
        <div className="rc-share-origins" aria-hidden="true" />
      </div>
    </>
  )
}

export function SharePage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const { roles } = useSession()
  const allowed = canReviewRejections(roles)
  const load = useCallback(
    () =>
      Promise.all([
        client.getOpeningText(openingId),
        client.getOpeningSources(openingId).catch(() => null),
      ] as const),
    [client, openingId],
  )
  const { state, reload } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  if (state.status === 'loading') return <ShareLoading openingId={openingId} />
  const missing = state.status === 'error' && state.error instanceof ApiError && state.error.status === 404
  if (state.status === 'error' && !missing) return <LoadError onRetry={reload} />
  const [opening, origins] = state.status === 'ready' ? state.data : [null, null]
  if (!allowed || !opening?.draft || !opening.slug || opening.status !== 'open') {
    const reason = !allowed ? text.forbidden : missing ? messages.opening.notFound : text.closed
    return (
      <>
        <Top openingId={openingId} title={opening?.title ?? null} />
        <div className="e-body">
          <EmptyState
            icon={LockKey}
            title={reason.title}
            text={reason.text}
            action={
              <ButtonLink to={opening ? `/openings/${openingId}` : '/openings'}>
                {opening ? messages.openingText.back : messages.opening.backToOpenings}
              </ButtonLink>
            }
          />
        </div>
      </>
    )
  }
  return (
    <ShareView
      key={opening.id}
      opening={opening}
      draft={opening.draft}
      slug={opening.slug}
      origins={origins}
      origin={globalThis.location?.origin ?? ''}
    />
  )
}
