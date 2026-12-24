import { Eye } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { ButtonLink } from '../../ui/button.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPreview, loadPreviewLesson } from './build-api.js'
import { buildMessages } from './build-messages.js'
import { buildRoute, previewRoute, TrackCrumb } from './build-page.js'
import { FreeTrack } from './free-track.js'
import { messages } from './messages.js'
import { ReadingLesson } from './reading-lesson.js'
import { SurveyLesson } from './survey-lesson.js'
import { VideoLesson } from './video-lesson.js'

const t = buildMessages.preview

function PreviewNote() {
  return (
    <p className="lr-preview-note" role="note">
      <Eye aria-hidden="true" />
      {t.note}
    </p>
  )
}

const failure = { title: buildMessages.loadError, ...messages.failure }

export function PreviewPage() {
  const { trackId = '' } = useParams()
  const load = useMemo(() => loadPreview(trackId), [trackId])
  const resource = useResource(load)
  return (
    <>
      <TrackCrumb
        items={
          resource.status === 'ready'
            ? [{ label: resource.data.title, to: buildRoute(trackId) }, { label: buildMessages.page.preview }]
            : []
        }
      />
      <div className="e-body">
        <ResourceView resource={resource} loading={messages.loading} shape="groups" heading error={failure}>
          {(track) => (
            <>
              <PreviewNote />
              <FreeTrack
                track={track}
                actions={<ButtonLink to={buildRoute(track.id)}>{t.back}</ButtonLink>}
                hrefOf={(lesson) =>
                  lesson.linkedTrackId
                    ? `/tracks/${encodeURIComponent(lesson.linkedTrackId)}`
                    : `${previewRoute(track.id)}/lessons/${encodeURIComponent(lesson.id)}`
                }
              />
            </>
          )}
        </ResourceView>
      </div>
    </>
  )
}

export function PreviewLessonPage() {
  const { trackId = '', lessonId = '' } = useParams()
  const load = useMemo(() => loadPreviewLesson(trackId, lessonId), [trackId, lessonId])
  const resource = useResource(load)
  const back = previewRoute(trackId)
  return (
    <div className="e-body lr-body lr-lesson-body">
      <ResourceView resource={resource} loading={messages.loading} shape="lesson" error={failure}>
        {(view) => (
          <>
            <PreviewNote />
            {view.lesson.video ? (
              <VideoLesson
                view={view}
                video={view.lesson.video}
                confirmed={[]}
                onConfirm={() => {}}
                backTo={back}
              />
            ) : view.lesson.material ? (
              <ReadingLesson view={view} url={view.lesson.material.url} backTo={back} />
            ) : view.lesson.survey ? (
              <SurveyLesson view={view} questions={view.lesson.survey.questions} backTo={back} />
            ) : null}
          </>
        )}
      </ResourceView>
    </div>
  )
}
