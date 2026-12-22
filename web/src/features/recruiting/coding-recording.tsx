import { ChatCircleText, ClipboardText, NotePencil, WarningCircle } from '@phosphor-icons/react'
import type { Player as AsciinemaPlayer } from 'asciinema-player'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import type { RecruitingClient } from './api/client.js'
import type { CodingAttempt, CodingPaste, CodingRemark } from './api/schemas.js'
import { elapsedClock, secondsClock } from './coding.js'
import { agentLabel, agentNames } from './live-agents.js'
import { messages } from './messages.js'
import { MAIN_AGENT } from './turns.js'
import { useLoader } from './use-loader.js'

const text = messages.coding.recording

export const recordingSpeeds = ['1', '2', '4', '8'] as const
export type RecordingSpeed = (typeof recordingSpeeds)[number]

export function pasteSeconds(startedAt: string, paste: CodingPaste): number {
  return Math.max(0, (Date.parse(paste.createdAt) - Date.parse(startedAt)) / 1000)
}

export function pasteLabel(paste: CodingPaste): string {
  const chars = plural(paste.data.chars, text.chars)
  if (paste.data.source === 'terminal') return interpolate(text.inTerminal, { chars })
  if (paste.data.path) return interpolate(text.inEditor, { chars, path: paste.data.path })
  return interpolate(text.inEditorNoPath, { chars })
}

export function pasteMarkers(attempt: Pick<CodingAttempt, 'startedAt' | 'pastes'>): [number, string][] {
  return attempt.pastes.map((paste) => [pasteSeconds(attempt.startedAt, paste), pasteLabel(paste)])
}

export function RemarksSection({
  remarks,
  active = null,
  onSeek,
}: {
  remarks: readonly CodingRemark[]
  active?: string | null
  onSeek?: (remark: CodingRemark) => void
}) {
  const titleId = useId()
  const copy = messages.coding.remarks
  if (remarks.length === 0) return null
  return (
    <section className="rc-coding-section rc-remarks" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label rc-live-note-title">
        {copy.title}
        <HelpTip label={copy.helpLabel} text={copy.help} />
      </h3>
      <ol>
        {remarks.map((remark) => {
          const time = secondsClock(remark.atSeconds)
          const Icon = remark.kind === 'note' ? NotePencil : ChatCircleText
          return (
            <li key={remark.id} aria-current={active === remark.id ? 'true' : undefined}>
              {onSeek ? (
                <Button
                  size="sm"
                  variant="quiet"
                  className="rc-remark-time e-num"
                  aria-label={interpolate(copy.seekTo, { time })}
                  onClick={() => onSeek(remark)}
                >
                  {time}
                </Button>
              ) : (
                <span className="rc-remark-time e-num">{time}</span>
              )}
              <div className="rc-remark-body">
                <p className="rc-live-remark-kind">
                  <Icon aria-hidden="true" />
                  {copy[remark.kind]} · {remark.authorName ?? copy.someone}
                </p>
                <p className="rc-live-remark-text">{remark.text}</p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

type Load =
  { status: 'loading' } | { status: 'ready'; data: string } | { status: 'missing' } | { status: 'failed' }

function Player({
  data,
  markers,
  speed,
  onReady,
}: {
  data: string
  markers: [number, string][]
  speed: RecordingSpeed
  onReady: (player: AsciinemaPlayer | null) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const resume = useRef({ at: 0, playing: false })
  useEffect(() => {
    const element = box.current
    if (!element) return
    let player: AsciinemaPlayer | null = null
    let disposed = false
    void Promise.all([
      import('asciinema-player'),
      import('asciinema-player/dist/bundle/asciinema-player.css'),
    ]).then(([module]) => {
      if (disposed) return
      const { at, playing } = resume.current
      player = module.create({ data }, element, {
        markers,
        speed: Number(speed),
        autoPlay: playing,
        preload: true,
        controls: true,
        fit: 'both',
        terminalFontSize: 'small',
        cursorMode: 'hidden',
      })
      player.addEventListener('playing', () => {
        resume.current.playing = true
      })
      player.addEventListener('pause', () => {
        resume.current.playing = false
      })
      player.addEventListener('ended', () => {
        resume.current.playing = false
      })
      if (at > 0) void player.seek(at)
      onReady(player)
    })
    return () => {
      disposed = true
      if (player) {
        resume.current.at = player.getCurrentTime()
        player.dispose()
      }
      onReady(null)
    }
  }, [data, markers, speed, onReady])
  return <div ref={box} className="rc-recording-player" />
}

export function RecordingSection({
  attempt,
  client,
}: {
  attempt: CodingAttempt
  client: Pick<RecruitingClient, 'getCodingRecording'>
}) {
  const titleId = useId()
  const pastesId = useId()
  const recorded = attempt.agents.filter((agent) => agent.hasRecording)
  const [agentKey, setAgentKey] = useState(MAIN_AGENT)
  const names = agentNames(attempt.agents)
  const opened = recorded.find((agent) => agent.key === agentKey)?.createdAt
  const offset = opened ? Math.max(0, (Date.parse(opened) - Date.parse(attempt.startedAt)) / 1000) : 0
  const fetchRecording = useCallback(
    () => client.getCodingRecording(attempt.id, agentKey),
    [client, attempt.id, agentKey],
  )
  const { state, reload } = useLoader(fetchRecording)
  const [speed, setSpeed] = useState<RecordingSpeed>('1')
  const player = useRef<AsciinemaPlayer | null>(null)
  const playerBox = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<number | string | null>(null)
  const markers = useMemo(
    () =>
      pasteMarkers(attempt)
        .map(([at, label]): [number, string] => [at - offset, label])
        .filter(([at]) => at >= 0),
    [attempt, offset],
  )
  const load: Load =
    state.status === 'ready'
      ? { status: 'ready', data: state.data }
      : state.status === 'error'
        ? { status: state.error instanceof ApiError && state.error.status === 404 ? 'missing' : 'failed' }
        : { status: 'loading' }

  const ready = useCallback((next: AsciinemaPlayer | null) => {
    player.current = next
  }, [])

  const seek = (index: number | string, seconds: number) => {
    setActive(index)
    void player.current?.seek(Math.max(0, seconds - offset))
    playerBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <section className="rc-coding-section rc-replay" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {text.title}
      </h3>
      {recorded.length ? (
        <ChoiceGroup
          label={text.whose}
          value={agentKey}
          onChange={setAgentKey}
          choices={[MAIN_AGENT, ...recorded.map((agent) => agent.key)].map((key) => ({
            id: key,
            label: agentLabel(names, key),
          }))}
        />
      ) : null}
      {load.status === 'ready' ? (
        <div ref={playerBox} className="rc-recording-stage">
          <Player data={load.data} markers={markers} speed={speed} onReady={ready} />
          <RadioGroup
            className="rc-recording-speed"
            label={text.speed}
            look="pill"
            value={speed}
            onChange={setSpeed}
            options={recordingSpeeds.map((value) => ({ value, label: `${value}×` }))}
          />
        </div>
      ) : load.status === 'loading' ? (
        <div className="rc-recording-player rc-recording-bone" role="status" aria-busy="true">
          <i className="sk-bone" />
          <span className="e-visually-hidden">{text.loading}</span>
        </div>
      ) : (
        <p className="rc-recording-note" role={load.status === 'failed' ? 'alert' : undefined}>
          <WarningCircle aria-hidden="true" />
          {load.status === 'missing' ? text.missing : text.failed}
          {load.status === 'failed' ? (
            <Button size="sm" onClick={reload}>
              {text.retry}
            </Button>
          ) : null}
        </p>
      )}
      <RemarksSection
        remarks={attempt.remarks}
        active={typeof active === 'string' ? active : null}
        onSeek={load.status === 'ready' ? (remark) => seek(remark.id, remark.atSeconds) : undefined}
      />
      {attempt.pastes.length > 0 ? (
        <section
          className="rc-recording-pastes"
          aria-labelledby={pastesId}
          aria-describedby={`${pastesId}-help`}
        >
          <h4 id={pastesId} className="rc-brief-label">
            {text.pastes}
          </h4>
          <p id={`${pastesId}-help`} className="rc-recording-help">
            {text.pastesHelp}
          </p>
          <ol>
            {attempt.pastes.map((paste, index) => {
              const seconds = pasteSeconds(attempt.startedAt, paste)
              const time = elapsedClock(attempt.startedAt, paste.createdAt)
              const label = pasteLabel(paste)
              return (
                <li key={`${paste.createdAt}-${paste.data.source}-${paste.data.chars}`}>
                  <Button
                    size="sm"
                    variant="quiet"
                    className="rc-recording-paste"
                    disabled={load.status !== 'ready'}
                    aria-current={active === index ? 'true' : undefined}
                    aria-label={interpolate(text.seekTo, { time, label })}
                    onClick={() => seek(index, seconds)}
                  >
                    <span className="rc-recording-time e-num">{time}</span>
                    <ClipboardText className="rc-recording-icon" aria-hidden="true" />
                    <span>{label}</span>
                  </Button>
                </li>
              )
            })}
          </ol>
        </section>
      ) : null}
    </section>
  )
}
