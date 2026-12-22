import { useCallback, useEffect, useRef, useState } from 'react'

export type MicrophoneState = 'asking' | 'ready' | 'denied' | 'missing' | 'unsupported' | 'failed'

export const LEVEL_BARS = 5
const LEVEL_INTERVAL_MS = 90

export const litBars = (level: number) =>
  Math.round(Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0)) * LEVEL_BARS)

export function microphoneFailure(error: unknown): MicrophoneState {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing'
  return 'failed'
}

const stop = (stream: MediaStream | null) => {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

function loudness(analyser: AnalyserNode, samples: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(samples)
  let sum = 0
  for (const sample of samples) sum += ((sample - 128) / 128) ** 2
  return Math.min(1, Math.sqrt(sum / samples.length) * 4)
}

export function useMicrophone(active: boolean) {
  const [state, setState] = useState<MicrophoneState>('asking')
  const [level, setLevel] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const stream = useRef<MediaStream | null>(null)
  const check = active ? attempt : null

  useEffect(() => {
    if (check === null) return
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unsupported')
      return
    }
    let cancelled = false
    let context: AudioContext | null = null
    let timer: ReturnType<typeof setInterval> | undefined
    setState('asking')
    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      (opened) => {
        if (cancelled) {
          stop(opened)
          return
        }
        stream.current = opened
        setState('ready')
        context = new AudioContext()
        const analyser = context.createAnalyser()
        analyser.fftSize = 512
        context.createMediaStreamSource(opened).connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)
        timer = setInterval(() => setLevel(litBars(loudness(analyser, samples))), LEVEL_INTERVAL_MS)
      },
      (error: unknown) => {
        if (!cancelled) setState(microphoneFailure(error))
      },
    )
    return () => {
      cancelled = true
      clearInterval(timer)
      void context?.close().catch(() => undefined)
      stop(stream.current)
      stream.current = null
      setLevel(0)
    }
  }, [check])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  return { state, level, retry }
}

export type MicrophoneCheckState = ReturnType<typeof useMicrophone>
