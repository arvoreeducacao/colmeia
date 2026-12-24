import { ClipboardText, DownloadSimple } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { type Resource, useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { TrackCrumb } from './build-page.js'
import { messages } from './messages.js'
import {
  loadSurvey,
  loadThemes,
  remindPending,
  type SurveyReminders,
  type SurveyReport,
  type SurveyThemes,
} from './survey-api.js'
import { surveyMessages } from './survey-messages.js'
import {
  decimal,
  pendingText,
  type ScoreLine,
  scoreLines,
  surveyCsv,
  surveySummary,
  type TextLine,
  textLines,
} from './survey-view.js'
import { downloadText } from './training-csv.js'
import '../recruiting/my-openings.css'
import './survey.css'

const t = surveyMessages.report
const shownFirst = 3

const localToday = () => new Date().toLocaleDateString('en-CA')

const monthOf = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' })

function Scores({ lines }: { lines: readonly ScoreLine[] }) {
  if (lines.length === 0) return null
  return (
    <section aria-labelledby="sv-scores">
      <h3 className="mo-group-title sv-title" id="sv-scores">
        {t.scores} <span className="mo-muted">{t.scale}</span>
      </h3>
      <ul className="mo-list">
        {lines.map((line) => (
          <li key={line.id} className="mo-row sv-line">
            <div className="mo-text">
              <h4 className="mo-title">{line.text}</h4>
              <p className="mo-muted">{interpolate(t.high, { high: line.high, count: line.count })}</p>
            </div>
            <span className="lr-bar sv-bar" aria-hidden="true">
              <i style={{ width: `${((line.mean ?? 0) / 5) * 100}%` }} />
            </span>
            <span className="sv-mean">
              <span aria-hidden="true">{line.mean === null ? '—' : decimal(line.mean)}</span>
              <span className="e-visually-hidden">
                {interpolate(t.meanLabel, { mean: line.mean === null ? '0' : decimal(line.mean) })}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Texts({ line }: { line: TextLine }) {
  const [all, setAll] = useState(false)
  const shown = all ? line.answers : line.answers.slice(0, shownFirst)
  const id = `sv-text-${line.id}`
  return (
    <section aria-labelledby={id}>
      <h3 className="mo-group-title sv-title" id={id}>
        {line.text} <span className="mo-muted">{plural(line.answers.length, t.texts)}</span>
      </h3>
      {line.answers.length === 0 ? <p className="mo-muted sv-none">{t.noTexts}</p> : null}
      <ul className="mo-list">
        {shown.map((answer) => (
          <li key={answer.personId} className="mo-row sv-text">
            <p>{answer.text}</p>
            <span className="mo-muted">
              {interpolate(t.by, { name: answer.name, month: monthOf(answer.answeredOn) })}
            </span>
          </li>
        ))}
      </ul>
      {line.answers.length > shownFirst ? (
        <Button variant="tertiary" size="sm" className="sv-more" onClick={() => setAll(!all)}>
          {all ? t.fewer : interpolate(t.all, { count: line.answers.length })}
        </Button>
      ) : null}
    </section>
  )
}

function ThemesText({ themes }: { themes: Resource<SurveyThemes> }) {
  if (themes.status === 'loading') return <p className="mo-muted">{t.themesLoading}</p>
  if (themes.status === 'error') return <p className="mo-muted">{t.themesError}</p>
  return (
    <>
      <ul className="sv-themes">
        {themes.data.themes.map((theme) => (
          <li key={theme.text}>
            {theme.text} {plural(theme.people, t.citedBy)}
          </li>
        ))}
      </ul>
      <p className="mo-muted">{themes.data.themes.length > 0 ? t.byAi : t.themesNone}</p>
    </>
  )
}

function Remind({ count, onRemind }: { count: number; onRemind: () => Promise<SurveyReminders> }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      const { failed } = await onRemind()
      setNote(failed > 0 ? plural(failed, t.remindPartly) : null)
      setAsking(false)
    } catch {
      setError(t.remindFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {count > 0 ? (
        <ConfirmPopover
          open={asking}
          onOpenChange={setAsking}
          trigger={<Button size="sm">{plural(count, t.remind)}</Button>}
          title={t.remindTitle}
          text={plural(count, t.remindText)}
          confirmLabel={t.remindConfirm}
          cancelLabel={surveyMessages.cancel}
          busy={busy}
          error={error}
          onConfirm={() => void send()}
        />
      ) : null}
      {note ? (
        <p className="mo-muted" role="status">
          {note}
        </p>
      ) : null}
    </>
  )
}

export function SurveyReportView({
  report,
  themes,
  today = localToday(),
  onRemind,
}: {
  report: SurveyReport
  themes: Resource<SurveyThemes>
  today?: string
  onRemind: () => Promise<SurveyReminders>
}) {
  const texts = textLines(report)
  const written = new Set(texts.flatMap((line) => line.answers.map((answer) => answer.personId))).size
  const waiting = report.pending.filter((person) => person.remindedOn !== today).length
  return (
    <div className="mo sv">
      <div className="sv-head">
        <ModelHead
          title={report.lesson.title}
          summary={surveySummary(report)}
          actions={
            <Button
              disabled={report.answers.length === 0}
              onClick={() =>
                downloadText(
                  interpolate(t.csvName, { track: report.track.id }),
                  surveyCsv(report),
                  'text/csv;charset=utf-8',
                )
              }
            >
              <DownloadSimple aria-hidden="true" />
              {t.download}
            </Button>
          }
        />
      </div>
      <div className="mo-main">
        {report.answers.length === 0 ? (
          <ListEmpty title={t.none} />
        ) : (
          <>
            <Scores lines={scoreLines(report)} />
            {texts.map((line) => (
              <Texts key={line.id} line={line} />
            ))}
          </>
        )}
      </div>
      <aside className="mo-side sv-side">
        {texts.length > 0 ? (
          <section aria-labelledby="sv-themes" className="sv-block">
            <h3 className="lr-side-title" id="sv-themes">
              {t.themes}
            </h3>
            {written < 3 ? <p className="mo-muted">{t.themesFew}</p> : <ThemesText themes={themes} />}
          </section>
        ) : null}
        <section aria-labelledby="sv-waiting" className="sv-block">
          <h3 className="lr-side-title" id="sv-waiting">
            {t.pending}
          </h3>
          {report.pending.length === 0 ? (
            <p className="mo-muted">{report.answers.length > 0 ? t.pendingNone : t.nobody}</p>
          ) : (
            <ul className="sv-waiting">
              {report.pending.map((person) => (
                <li key={person.personId}>
                  <span>{person.name}</span>
                  <span className="mo-muted">{pendingText(person, today)}</span>
                </li>
              ))}
            </ul>
          )}
          <Remind count={waiting} onRemind={onRemind} />
        </section>
      </aside>
    </div>
  )
}

export function SurveyPage() {
  const { trackId = '', lessonId = '' } = useParams()
  const load = useMemo(() => loadSurvey(trackId, lessonId), [trackId, lessonId])
  const themesOf = useMemo(() => loadThemes(trackId, lessonId), [trackId, lessonId])
  const { resource, reload } = useReloadable(() => load)
  const themes = useResource(themesOf)
  const forbidden =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 403
  return (
    <>
      <TrackCrumb
        items={
          resource.status === 'ready'
            ? [
                {
                  label: resource.data.track.title,
                  to: `/tracks/${encodeURIComponent(resource.data.track.id)}`,
                },
                { label: resource.data.lesson.title },
              ]
            : []
        }
      />
      <div className="e-body">
        {forbidden ? (
          <EmptyState icon={ClipboardText} title={t.forbidden.title} text={t.forbidden.text} />
        ) : (
          <ResourceView
            resource={resource}
            loading={messages.loading}
            shape="results"
            stats={3}
            error={{ title: t.loadError, ...messages.failure }}
          >
            {(report) => (
              <SurveyReportView
                report={report}
                themes={themes}
                onRemind={async () => {
                  const result = await remindPending(trackId, lessonId)
                  reload()
                  return result
                }}
              />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
