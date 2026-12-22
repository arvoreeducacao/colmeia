import { ArrowSquareOut, FileText, MonitorPlay, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { type LessonVideo, type LessonView, lessonFile } from './api.js'
import { buildMessages } from './build-messages.js'
import { embedUrl } from './embed.js'
import { messages } from './messages.js'
import { trackRoute } from './my-tracks-page.js'
import { OutsideLink } from './reading-lesson.js'

const text = messages.lesson.video
const saveEverySeconds = 5
const nearEndSeconds = 10

export const positionKey = (trackId: string, lessonId: string) => `colmeia.video.${trackId}.${lessonId}`

function readPosition(key: string): number {
  try {
    const seconds = Number(globalThis.localStorage?.getItem(key))
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  } catch {
    return 0
  }
}

function writePosition(key: string, seconds: number) {
  try {
    if (seconds > 0) globalThis.localStorage?.setItem(key, String(Math.floor(seconds)))
    else globalThis.localStorage?.removeItem(key)
  } catch {
    return
  }
}

export function resumeAt(saved: number, duration: number): number {
  return saved > 0 && saved < duration - nearEndSeconds ? saved : 0
}

function Player({ view, video }: { view: LessonView; video: LessonVideo }) {
  const player = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const key = positionKey(view.track.id, view.lesson.id)
  const position = useRef(0)
  const source = (name: string) => lessonFile(view.track.id, view.lesson.id, name)

  useEffect(() => {
    position.current = readPosition(key)
  }, [key])

  const reload = () => {
    setFailed(false)
    player.current?.load()
  }

  return (
    <div className="lr-video-box">
      {/* biome-ignore lint/a11y/useMediaCaption: the captions track is there whenever the lesson has captions */}
      <video
        ref={player}
        className="lr-video"
        controls
        playsInline
        preload="metadata"
        src={source('video')}
        aria-label={interpolate(text.label, { title: view.lesson.title })}
        onLoadedMetadata={(event) => {
          event.currentTarget.currentTime = resumeAt(position.current, event.currentTarget.duration)
        }}
        onTimeUpdate={(event) => {
          const now = event.currentTarget.currentTime
          if (Math.abs(now - position.current) < saveEverySeconds) return
          position.current = now
          writePosition(key, now)
        }}
        onEnded={() => {
          position.current = 0
          writePosition(key, 0)
        }}
        onError={() => setFailed(true)}
      >
        {video.captions ? (
          <track kind="captions" srcLang="pt-BR" label={text.captions} src={source('captions')} />
        ) : null}
      </video>
      {failed ? (
        <div className="lr-video-failed" role="alert">
          <p>{text.failed}</p>
          <Button onClick={reload}>{text.retry}</Button>
        </div>
      ) : null}
    </div>
  )
}

function LinkedVideo({ title, url }: { title: string; url: string }) {
  const embed = embedUrl(url)
  if (!embed) {
    return (
      <div className="lr-reading">
        <p className="lr-video-tip">{buildMessages.lesson.outside}</p>
        <OutsideLink url={url} label={buildMessages.lesson.openVideo} />
      </div>
    )
  }
  return (
    <>
      <div className="lr-video-box">
        <iframe
          className="lr-video lr-video-frame"
          src={embed}
          title={interpolate(text.label, { title })}
          allow="fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <p className="lr-video-trouble">
        {buildMessages.lesson.trouble}{' '}
        <a href={url} target="_blank" rel="noreferrer">
          {buildMessages.lesson.openVideo}
          <span className="e-visually-hidden">, {text.opensTab}</span>
        </a>
      </p>
    </>
  )
}

export function VideoLesson({
  view,
  video,
  confirmed,
  onConfirm,
  onFinish,
  backTo = trackRoute(view.track.id),
}: {
  view: LessonView
  video: LessonVideo
  confirmed: string[]
  onConfirm: (confirmed: string[]) => void
  onFinish?: () => void
  backTo?: string
}) {
  const ready = video.confirmations.every((item) => confirmed.includes(item.id))
  return (
    <div className="lr-run">
      <div className="lr-top">
        <Link to={backTo} className="lr-close" aria-label={messages.lesson.close}>
          <X aria-hidden="true" />
        </Link>
      </div>
      <div className="lr-stage lr-stage-video">
        <p className="lr-eyebrow">
          <MonitorPlay aria-hidden="true" />
          {interpolate(text.eyebrow, { minutes: plural(video.minutes, messages.minutes) })}
        </p>
        <h1 className="lr-prompt">{view.lesson.title}</h1>
        {view.lesson.tip ? <p className="lr-video-tip">{view.lesson.tip}</p> : null}
        {video.url ? (
          <LinkedVideo title={view.lesson.title} url={video.url} />
        ) : (
          <Player view={view} video={video} />
        )}
        {video.materials.length > 0 ? (
          <section className="lr-video-section" aria-labelledby="lr-materials">
            <h2 id="lr-materials">{text.materials}</h2>
            <ul className="lr-materials">
              {video.materials.map((material) => (
                <li key={material.id}>
                  <a
                    className="lr-material"
                    href={material.url ?? lessonFile(view.track.id, view.lesson.id, material.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <FileText aria-hidden="true" />
                    <span className="lr-material-text">
                      <span className="lr-material-title">{material.title}</span>
                      {material.detail ? <span className="lr-material-detail">{material.detail}</span> : null}
                    </span>
                    <ArrowSquareOut aria-hidden="true" />
                    <span className="e-visually-hidden">, {text.opensTab}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {video.confirmations.length > 0 ? (
          <fieldset className="lr-video-section lr-confirm">
            <legend>{text.confirm}</legend>
            {video.confirmations.map((item) => (
              <Checkbox
                key={item.id}
                checked={confirmed.includes(item.id)}
                onChange={(on) =>
                  onConfirm(on ? [...confirmed, item.id] : confirmed.filter((id) => id !== item.id))
                }
              >
                <span>{item.text}</span>
              </Checkbox>
            ))}
          </fieldset>
        ) : null}
      </div>
      {onFinish ? (
        <div className="lr-foot">
          <div className="lr-foot-inner">
            {ready ? null : (
              <p id="lr-confirm-pending" className="lr-instruction">
                {text.pending}
              </p>
            )}
          </div>
          <Button
            variant="primary"
            size="lg"
            className="lr-foot-button"
            disabled={!ready}
            aria-describedby={ready ? undefined : 'lr-confirm-pending'}
            onClick={onFinish}
          >
            {text.finish}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
