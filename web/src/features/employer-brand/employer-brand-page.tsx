import { ArrowUpRight, CaretDown, Megaphone } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Textarea } from '../../ui/input.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type Brand,
  type BrandChange,
  changeBrand,
  loadBrand,
  type Review,
  type Terms,
  type Theme,
} from './api.js'
import { brandMessages as t } from './messages.js'
import {
  dayOf,
  evidenceOf,
  glassdoorLine,
  parseTerms,
  type RecentItem,
  type RecentTab,
  ratingText,
  recentItems,
  reviewTitle,
  searchLine,
  shortDate,
  unreadReviews,
} from './view.js'

const PAGE = 10
const RUNNING_REFRESH_MS = 5000

type Act = (change: BrandChange, undo?: { text: string; change: BrandChange }) => Promise<boolean>

function OutLink({ item, children }: { item: RecentItem; children: ReactNode }) {
  if (!item.url) return null
  return (
    <a
      className="eb-open"
      href={item.url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={interpolate(t.recent.openLabel, { title: item.title })}
    >
      {children}
      <ArrowUpRight weight="bold" aria-hidden="true" />
    </a>
  )
}

export function Hero({
  reviews,
  now,
  busy,
  act,
}: {
  reviews: readonly Review[]
  now: Date
  busy: boolean
  act: Act
}) {
  const [review] = reviews
  if (!review) return null
  return (
    <section className="eb-hero" aria-labelledby="eb-hero-title">
      <p className="eb-hero-eyebrow">
        {t.hero.eyebrow}
        {review.kind === 'interview_review' ? ` ${t.hero.interview}` : ''}
        <span className="e-muted"> · {t.hero.source}</span>
      </p>
      <h3 id="eb-hero-title" className="eb-hero-title">
        {reviewTitle(review)}
      </h3>
      <p className="eb-hero-facts">
        {review.rating === null ? null : (
          <span>{interpolate(t.hero.rating, { rating: ratingText(review.rating) })}</span>
        )}
        <span>{interpolate(t.hero.arrived, { date: shortDate(dayOf(review.receivedAt), now) })}</span>
        {reviews.length > 1 ? <span>{plural(reviews.length - 1, t.hero.more)}</span> : null}
      </p>
      <div className="eb-hero-actions">
        {review.url ? (
          <a className="e-btn e-btn-primary" href={review.url} target="_blank" rel="noreferrer noopener">
            {t.hero.open}
            <ArrowUpRight weight="bold" aria-hidden="true" />
          </a>
        ) : null}
        <Button
          disabled={busy}
          onClick={() =>
            void act(
              { kind: 'read', id: review.id, read: true },
              { text: t.hero.readLine, change: { kind: 'read', id: review.id, read: false } },
            )
          }
        >
          {t.hero.read}
        </Button>
      </div>
    </section>
  )
}

function ThemeRow({
  brand,
  theme,
  now,
  busy,
  act,
}: {
  brand: Brand
  theme: Theme
  now: Date
  busy: boolean
  act: Act
}) {
  const [open, setOpen] = useState(false)
  const evidence = evidenceOf(brand, theme)
  const count = plural(evidence.length, t.themes.evidence)
  const panel = `eb-theme-${theme.id}`
  return (
    <li className="eb-theme">
      <p className="eb-theme-title">{theme.title}</p>
      <button
        type="button"
        className="eb-link eb-toggle"
        aria-expanded={open}
        aria-controls={panel}
        aria-label={interpolate(t.themes.evidenceLabel, { count, theme: theme.title })}
        onClick={() => setOpen((value) => !value)}
      >
        {count}
        <CaretDown weight="bold" aria-hidden="true" />
      </button>
      {open ? (
        <div id={panel} className="eb-evidence">
          <ul>
            {evidence.map((item) => (
              <li key={item.id}>
                <span className="eb-source">
                  {item.source} · {item.day ? shortDate(item.day, now) : t.recent.noDate}
                </span>
                <span>{item.title}</span>
                <OutLink item={item}>{t.recent.open}</OutLink>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="eb-link"
            disabled={busy}
            onClick={() =>
              void act(
                { kind: 'dismiss_theme', id: theme.id, dismissed: true },
                {
                  text: interpolate(t.themes.removed, { theme: theme.title }),
                  change: { kind: 'dismiss_theme', id: theme.id, dismissed: false },
                },
              )
            }
          >
            {t.themes.remove}
          </button>
        </div>
      ) : null}
    </li>
  )
}

export function Themes({ brand, now, busy, act }: { brand: Brand; now: Date; busy: boolean; act: Act }) {
  const shown = brand.themes.filter((theme) => !theme.dismissed)
  return (
    <section className="eb-section" aria-labelledby="eb-themes-title">
      <h3 id="eb-themes-title" className="eb-section-title">
        {t.themes.title}
        <HelpTip label={t.themes.title} text={t.themes.help} />
      </h3>
      {shown.length === 0 ? (
        <p className="eb-none">{t.themes.none}</p>
      ) : (
        <div className="eb-tones">
          {(['praise', 'complaint'] as const).map((tone) => {
            const themes = shown.filter((theme) => theme.tone === tone)
            return (
              <div key={tone}>
                <h4 className="eb-tone">{t.themes[tone]}</h4>
                {themes.length === 0 ? (
                  <p className="eb-none">
                    {tone === 'praise' ? t.themes.nonePraise : t.themes.noneComplaint}
                  </p>
                ) : (
                  <ul className="eb-themes">
                    {themes.map((theme) => (
                      <ThemeRow key={theme.id} brand={brand} theme={theme} now={now} busy={busy} act={act} />
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export function Recent({ brand, now, busy, act }: { brand: Brand; now: Date; busy: boolean; act: Act }) {
  const [tab, setTab] = useState<RecentTab>('all')
  const [limit, setLimit] = useState(PAGE)
  const items = recentItems(brand)
  const inTab = tab === 'all' ? items : items.filter((item) => item.tab === tab)
  const tabs = (['all', 'glassdoor', 'linkedin', 'web'] as const).map((id) => ({
    id,
    label: t.recent.tabs[id],
    count: id === 'all' ? items.length : items.filter((item) => item.tab === id).length,
  }))
  if (items.length === 0)
    return <EmptyState icon={Megaphone} title={t.recent.emptyTitle} text={t.recent.emptyText} />
  return (
    <section className="eb-section" aria-labelledby="eb-recent-title">
      <h3 id="eb-recent-title" className="eb-section-title is-open">
        {t.recent.title}
        <HelpTip label={t.recent.title} text={t.recent.help} />
      </h3>
      <FilterTabs
        label={t.recent.tabsLabel}
        tabs={tabs}
        value={tab}
        onChange={(next) => {
          setTab(next)
          setLimit(PAGE)
        }}
      />
      {inTab.length === 0 ? <ListEmpty title={t.recent.emptyTab} /> : null}
      <ul className="eb-list">
        {inTab.slice(0, limit).map((item) => (
          <li key={item.id} className="eb-row">
            <span className="eb-day">{item.day ? shortDate(item.day, now) : t.recent.noDate}</span>
            <div className="eb-text">
              <p className="eb-source">
                {item.source}
                {item.unread ? (
                  <span className="eb-new">
                    <StatusDot status="info" />
                    {t.recent.isNew}
                  </span>
                ) : null}
              </p>
              <p className="eb-title">{item.title}</p>
              {item.excerpt ? <p className="eb-excerpt">{item.excerpt}</p> : null}
            </div>
            <div className="eb-row-actions">
              {item.tab === 'glassdoor' ? null : (
                <Button
                  variant="tertiary"
                  size="sm"
                  disabled={busy}
                  aria-label={interpolate(t.recent.dismissLabel, { title: item.title })}
                  onClick={() =>
                    void act(
                      { kind: 'dismiss_mention', id: item.id, dismissed: true },
                      {
                        text: interpolate(t.recent.dismissed, { title: item.title }),
                        change: { kind: 'dismiss_mention', id: item.id, dismissed: false },
                      },
                    )
                  }
                >
                  {t.recent.dismiss}
                </Button>
              )}
              <OutLink item={item}>{t.recent.open}</OutLink>
            </div>
          </li>
        ))}
      </ul>
      {inTab.length > limit ? (
        <Button variant="quiet" size="sm" onClick={() => setLimit((value) => value + PAGE)}>
          {interpolate(t.recent.more, { count: Math.min(PAGE, inTab.length - limit) })}
        </Button>
      ) : null}
    </section>
  )
}

const searchDots: Record<Brand['sources']['search']['state'], Status> = {
  off: 'idle',
  never: 'idle',
  running: 'agent',
  done: 'ok',
  failed: 'risk',
}

const glassdoorDots: Record<Brand['sources']['glassdoor']['state'], Status> = {
  off: 'idle',
  waiting: 'warn',
  on: 'ok',
}

export function Side({
  brand,
  now,
  busy,
  act,
  onEdit,
}: {
  brand: Brand
  now: Date
  busy: boolean
  act: Act
  onEdit: () => void
}) {
  const { search, glassdoor } = brand.sources
  const { terms } = brand
  return (
    <aside className="eb-side" aria-label={t.side.sources}>
      <section>
        <h3 className="eb-side-title">{t.side.sources}</h3>
        <ul className="eb-sources">
          <li>
            <StatusDot status={glassdoorDots[glassdoor.state]} />
            <div>
              <b>{t.side.glassdoor}</b>
              <p>{glassdoorLine(brand, now)}</p>
            </div>
          </li>
          <li>
            {search.state === 'running' ? (
              <AiMark state="working" />
            ) : (
              <StatusDot status={searchDots[search.state]} />
            )}
            <div>
              <b>
                {t.side.search}
                <HelpTip label={t.side.search} text={t.side.searchHelp} align="end" />
              </b>
              <p role={search.state === 'running' ? 'status' : undefined}>{searchLine(brand, now)}</p>
              {search.state !== 'off' && search.state !== 'running' && terms.search.length > 0 ? (
                <button
                  type="button"
                  className="eb-link"
                  disabled={busy}
                  onClick={() => void act({ kind: 'search' })}
                >
                  {t.side.searchNow}
                </button>
              ) : null}
            </div>
          </li>
        </ul>
      </section>
      <section>
        <h3 className="eb-side-title">
          {t.side.terms}
          <button type="button" className="eb-link" aria-label={t.side.editLabel} onClick={onEdit}>
            {t.side.edit}
          </button>
        </h3>
        {terms.search.length === 0 ? (
          <p className="eb-side-note">{t.side.noTerms}</p>
        ) : (
          <ul className="eb-terms">
            {terms.search.map((term) => (
              <li key={term}>{term}</li>
            ))}
          </ul>
        )}
        {terms.ignore.length > 0 ? (
          <p className="eb-side-note">{interpolate(t.side.ignore, { terms: terms.ignore.join(', ') })}</p>
        ) : null}
      </section>
      <section>
        <h3 className="eb-side-title">{t.side.slack}</h3>
        {brand.slack ? (
          <dl className="eb-notices">
            <div>
              <dt>{t.side.slackReview}</dt>
              <dd>{t.side.slackReviewWhen}</dd>
            </div>
            <div>
              <dt>{t.side.slackMentions}</dt>
              <dd>{t.side.slackMentionsWhen}</dd>
            </div>
          </dl>
        ) : (
          <p className="eb-side-note">{t.side.slackOff}</p>
        )}
      </section>
    </aside>
  )
}

function TermsField({
  id,
  label,
  hint,
  value,
  error,
  onChange,
}: {
  id: string
  label: string
  hint: string
  value: string
  error: string | null
  onChange: (value: string) => void
}) {
  return (
    <div className="eb-field">
      <label htmlFor={id} className="e-label">
        {label}
      </label>
      <Textarea
        id={id}
        rows={4}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-note`}
        onChange={(event) => onChange(event.target.value)}
      />
      <span id={`${id}-note`} className={error ? 'e-field-error' : 'e-field-hint'}>
        {error ?? hint}
      </span>
    </div>
  )
}

export function TermsForm({
  terms,
  onSave,
  onClose,
}: {
  terms: Terms
  onSave: (terms: Terms) => Promise<boolean>
  onClose: () => void
}) {
  const [search, setSearch] = useState(terms.search.join('\n'))
  const [ignore, setIgnore] = useState(terms.ignore.join('\n'))
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle')
  const parsedSearch = parseTerms(search)
  const parsedIgnore = parseTerms(ignore)
  const invalid = parsedSearch.error !== null || parsedIgnore.error !== null
  return (
    <form
      className="eb-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (invalid || state === 'saving') return
        setState('saving')
        void onSave({ search: parsedSearch.terms, ignore: parsedIgnore.terms }).then((saved) => {
          if (saved) onClose()
          else setState('failed')
        })
      }}
    >
      <TermsField
        id="eb-terms-search"
        label={t.terms.search}
        hint={t.terms.searchHint}
        value={search}
        error={parsedSearch.error}
        onChange={setSearch}
      />
      <TermsField
        id="eb-terms-ignore"
        label={t.terms.ignore}
        hint={t.terms.ignoreHint}
        value={ignore}
        error={parsedIgnore.error}
        onChange={setIgnore}
      />
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          {t.terms.failure}
        </p>
      ) : null}
      <div className="eb-form-actions">
        <Button variant="quiet" onClick={onClose}>
          {t.terms.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={invalid || state === 'saving'}>
          {state === 'saving' ? t.terms.saving : t.terms.save}
        </Button>
      </div>
    </form>
  )
}

type Notice = { text: string; undo: BrandChange | null; failed: boolean }

export function EmployerBrandView({ data, now = new Date() }: { data: Brand; now?: Date }) {
  const [brand, setBrand] = useState(data)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => setBrand(data), [data])

  const running = brand.sources.search.state === 'running'
  useEffect(() => {
    if (!running) return
    const controller = new AbortController()
    const timer = setInterval(() => {
      loadBrand(controller.signal).then(setBrand, () => undefined)
    }, RUNNING_REFRESH_MS)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [running])

  const act: Act = async (change, undo) => {
    setBusy(true)
    try {
      setBrand(await changeBrand(change))
      setNotice(undo ? { text: undo.text, undo: undo.change, failed: false } : null)
      return true
    } catch {
      setNotice({ text: t.changeFailed, undo: null, failed: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  const unread = unreadReviews(brand)
  const mentions = brand.mentions.filter((mention) => !mention.dismissed).length
  return (
    <div className="eb">
      <div className="eb-main">
        <ModelHead
          eyebrow={t.eyebrow}
          title={t.title}
          summary={
            <>
              <b>{plural(unread.length, t.summary.reviews)}</b>, {plural(mentions, t.summary.mentions)}
            </>
          }
        />
        {notice ? (
          <p className="eb-notice" role={notice.failed ? 'alert' : 'status'}>
            {notice.text}
            {notice.undo ? (
              <button
                type="button"
                className="eb-link"
                disabled={busy}
                onClick={() => notice.undo && void act(notice.undo)}
              >
                {t.undo}
              </button>
            ) : null}
          </p>
        ) : null}
        <Hero reviews={unread} now={now} busy={busy} act={act} />
        {brand.reviews.length + mentions > 0 ? (
          <Themes brand={brand} now={now} busy={busy} act={act} />
        ) : null}
        <Recent brand={brand} now={now} busy={busy} act={act} />
      </div>
      <Side brand={brand} now={now} busy={busy} act={act} onEdit={() => setEditing(true)} />
      <Dialog open={editing} title={t.terms.title} onClose={() => setEditing(false)}>
        <TermsForm
          terms={brand.terms}
          onSave={(terms) => act({ kind: 'terms', terms })}
          onClose={() => setEditing(false)}
        />
      </Dialog>
    </div>
  )
}

export function EmployerBrandPage() {
  const load = useCallback((signal: AbortSignal) => loadBrand(signal), [])
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="rows" heading aside error={t.failure}>
          {(data) => <EmployerBrandView data={data} />}
        </ResourceView>
      </div>
    </>
  )
}
