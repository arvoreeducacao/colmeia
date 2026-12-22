import { CheckCircle } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { FileDrop } from '../../ui/file-drop.js'
import { buildMessages } from './build-messages.js'
import { maxVideoBytes, minutesOf, readVideo, sendVideo } from './video-upload-api.js'

const t = buildMessages.item.upload

type Sending = { name: string; share: number }

export function VideoUpload({
  file,
  error,
  onFile,
  onSending,
}: {
  file: string | null
  error?: string
  onFile: (file: string | null, minutes: number | null) => void
  onSending: (sending: boolean) => void
}) {
  const [sending, setSending] = useState<Sending | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const work = useRef<AbortController | null>(null)

  useEffect(() => () => work.current?.abort(), [])

  const take = async (chosen: File) => {
    setFailure(null)
    if (chosen.size > maxVideoBytes) return setFailure(t.tooBig)
    const control = new AbortController()
    work.current = control
    setSending({ name: chosen.name, share: 0 })
    onSending(true)
    try {
      const seconds = await readVideo(chosen)
      if (control.signal.aborted) return
      if (seconds === null) return setFailure(t.unreadable)
      const stored = await sendVideo(chosen, control.signal, (share) =>
        setSending({ name: chosen.name, share }),
      )
      setName(chosen.name)
      onFile(stored, minutesOf(seconds))
    } catch {
      if (!control.signal.aborted) setFailure(t.failed)
    } finally {
      if (work.current === control) {
        work.current = null
        setSending(null)
        onSending(false)
      }
    }
  }

  const stop = () => {
    work.current?.abort()
    work.current = null
    setSending(null)
    onSending(false)
  }

  if (sending) {
    const percent = Math.floor(sending.share * 100)
    return (
      <div className="lr-upload">
        <p className="lr-upload-name">{interpolate(t.sending, { name: sending.name })}</p>
        <div
          className="lr-upload-bar"
          role="progressbar"
          aria-label={t.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
        <div className="lr-upload-foot">
          <span>{percent}%</span>
          <Button size="sm" variant="quiet" onClick={stop}>
            {t.stop}
          </Button>
        </div>
      </div>
    )
  }

  if (file) {
    return (
      <div className="lr-upload lr-upload-done">
        <p className="lr-upload-name">
          <CheckCircle weight="fill" aria-hidden="true" />
          {name ?? t.stored}
        </p>
        <Button size="sm" variant="quiet" onClick={() => onFile(null, null)}>
          {t.change}
        </Button>
      </div>
    )
  }

  return (
    <FileDrop
      label={t.choose}
      prompt={t.prompt}
      hint={t.hint}
      accept="video/mp4,video/webm,.mp4,.webm"
      error={failure ?? error}
      onFile={(chosen) => void take(chosen)}
    />
  )
}
