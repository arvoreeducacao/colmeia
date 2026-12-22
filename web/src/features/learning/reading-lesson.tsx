import { ArrowSquareOut, FileText, X } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { Button } from '../../ui/button.js'
import type { LessonView } from './api.js'
import { buildMessages } from './build-messages.js'
import { messages } from './messages.js'

const t = buildMessages.lesson

export function OutsideLink({ url, label }: { url: string; label: string }) {
  return (
    <a className="lr-material" href={url} target="_blank" rel="noreferrer">
      <FileText aria-hidden="true" />
      <span className="lr-material-text">
        <span className="lr-material-title">{label}</span>
        <span className="lr-material-detail">{URL.canParse(url) ? new URL(url).hostname : null}</span>
      </span>
      <ArrowSquareOut aria-hidden="true" />
      <span className="e-visually-hidden">, {t.opensTab}</span>
    </a>
  )
}

export function ReadingLesson({
  view,
  url,
  backTo,
  onFinish,
}: {
  view: LessonView
  url: string
  backTo: string
  onFinish?: () => void
}) {
  return (
    <div className="lr-run">
      <div className="lr-top">
        <Link to={backTo} className="lr-close" aria-label={messages.lesson.close}>
          <X aria-hidden="true" />
        </Link>
      </div>
      <div className="lr-stage lr-stage-video">
        <p className="lr-eyebrow">
          <FileText aria-hidden="true" />
          {t.material}
        </p>
        <h1 className="lr-prompt">{view.lesson.title}</h1>
        {view.lesson.tip ? <p className="lr-video-tip">{view.lesson.tip}</p> : null}
        <div className="lr-reading">
          <OutsideLink url={url} label={t.open} />
        </div>
      </div>
      {onFinish ? (
        <div className="lr-foot">
          <div className="lr-foot-inner" />
          <Button variant="primary" size="lg" className="lr-foot-button" onClick={onFinish}>
            {t.finish}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
