import { ArrowLeft, ListChecks } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadTrackContent, type TrackContent } from './baits-api.js'
import { baitsMessages } from './baits-messages.js'
import { messages } from './messages.js'
import './email-board.css'

const t = baitsMessages.content

export function ContentView({ content }: { content: TrackContent }) {
  const { lessons } = content
  if (lessons.length === 0) return <EmptyState icon={ListChecks} title={t.empty.title} text={t.empty.text} />
  const total = lessons.reduce((sum, lesson) => sum + lesson.questions.length, 0)
  return (
    <>
      <p className="lr-proof-note">
        {content.title} · {plural(lessons.length, t.lessons)} · {plural(total, t.questions)}
      </p>
      <div className="eb-lessons">
        {lessons.map((lesson) => (
          <section key={lesson.id} className="eb-lesson" aria-labelledby={`bt-${lesson.id}`}>
            <header className="eb-lesson-head">
              <h2 id={`bt-${lesson.id}`} className="eb-title">
                {lesson.title}
              </h2>
              <span className="e-muted">{lesson.unit}</span>
            </header>
            <table className="e-tbl eb-questions">
              <thead>
                <tr>
                  <th scope="col">{t.kind}</th>
                  <th scope="col">{t.question}</th>
                </tr>
              </thead>
              <tbody>
                {lesson.questions.map((question) => (
                  <tr key={question.id}>
                    <td className="e-muted">{t.kinds[question.kind]}</td>
                    <td>{question.prompt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </>
  )
}

export function ContentPage() {
  const { trackId = '' } = useParams()
  const load = useMemo(() => loadTrackContent(trackId), [trackId])
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body lr-proof-body">
        <Link to={`/tracks/${encodeURIComponent(trackId)}`} className="lr-proof-back">
          <ArrowLeft aria-hidden="true" />
          {baitsMessages.back}
        </Link>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="list"
          error={{ title: t.loadError, ...messages.failure }}
        >
          {(content) => <ContentView content={content} />}
        </ResourceView>
      </div>
    </>
  )
}
