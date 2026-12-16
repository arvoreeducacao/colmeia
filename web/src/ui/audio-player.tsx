import { Pause, Play } from '@phosphor-icons/react'
import { type KeyboardEvent, type PointerEvent, type Ref, useImperativeHandle, useRef, useState } from 'react'
import { interpolate } from '../i18n/format.js'
import { Button } from './button.js'
import { messages } from './messages.js'

const text = messages.audio

export type AudioPlayerHandle = { seek: (seconds: number) => void }

export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

const smallStep = 5
const bigStep = 30

export function seekKey(key: string, current: number, total: number): number | null {
  const clamp = (value: number) => Math.min(Math.max(value, 0), total)
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(current + smallStep)
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(current - smallStep)
    case 'PageUp':
      return clamp(current + bigStep)
    case 'PageDown':
      return clamp(current - bigStep)
    case 'Home':
      return 0
    case 'End':
      return total
    default:
      return null
  }
}

export function AudioPlayer({
  src,
  label,
  duration: knownDuration = 0,
  onTimeChange,
  ref,
}: {
  src: string | null
  label: string
  duration?: number
  onTimeChange?: (seconds: number) => void
  ref?: Ref<AudioPlayerHandle>
}) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const [failed, setFailed] = useState(false)
  const total = loaded > 0 ? loaded : knownDuration
  const progress = total > 0 ? Math.min(current / total, 1) : 0

  const seek = (seconds: number) => {
    const element = audio.current
    const next = Math.min(Math.max(seconds, 0), total || seconds)
    if (element) element.currentTime = next
    setCurrent(next)
    onTimeChange?.(next)
  }

  useImperativeHandle(ref, () => ({
    seek: (seconds: number) => {
      seek(seconds)
      void audio.current?.play().catch(() => setFailed(true))
    },
  }))

  if (!src) return <p className="e-audio e-audio-missing">{text.missing}</p>

  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (element.paused) void element.play().catch(() => setFailed(true))
    else element.pause()
  }

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width <= 0 || total <= 0) return
    seek(((event.clientX - box.left) / box.width) * total)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = seekKey(event.key, current, total)
    if (next === null) return
    event.preventDefault()
    seek(next)
  }

  const position = interpolate(text.position, { current: clock(current), total: clock(total) })

  return (
    <div className="e-audio">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
        onLoadedMetadata={(event) => {
          const seconds = event.currentTarget.duration
          if (Number.isFinite(seconds) && seconds > 0) setLoaded(seconds)
        }}
        onTimeUpdate={(event) => {
          setCurrent(event.currentTarget.currentTime)
          onTimeChange?.(event.currentTarget.currentTime)
        }}
      >
        <track kind="captions" />
      </audio>
      <Button
        variant="primary"
        className="e-audio-toggle"
        aria-label={playing ? text.pause : text.play}
        disabled={failed}
        onClick={toggle}
      >
        {playing ? <Pause weight="fill" aria-hidden="true" /> : <Play weight="fill" aria-hidden="true" />}
      </Button>
      <div
        className="e-audio-track"
        role="slider"
        tabIndex={failed ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(current)}
        aria-valuetext={position}
        aria-disabled={failed || undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (failed) return
          event.currentTarget.setPointerCapture?.(event.pointerId)
          fromPointer(event)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) fromPointer(event)
        }}
      >
        <span className="e-audio-fill" style={{ width: `${progress * 100}%` }} />
        <span className="e-audio-thumb" style={{ left: `${progress * 100}%` }} />
      </div>
      <span className="e-audio-time e-num" aria-hidden="true">
        {clock(current)} / {clock(total)}
      </span>
      {failed ? (
        <p className="e-audio-error" role="alert">
          {text.failed}
        </p>
      ) : null}
    </div>
  )
}
