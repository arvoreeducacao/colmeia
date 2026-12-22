import type { VoiceConversation } from '@elevenlabs/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { TrialRequestError, trialApi } from './api.js'

export type CallPhase = 'idle' | 'starting' | 'live' | 'finishing' | 'failed'
export type CallLine = { id: number; speaker: 'candidate' | 'persona'; text: string }

const failureOf = (error: unknown) => {
  if (error instanceof TrialRequestError) return error.code
  if (error instanceof DOMException && ['NotAllowedError', 'NotFoundError'].includes(error.name))
    return 'microphone'
  return 'connection'
}

export function useCall({
  token,
  step,
  onFinished,
}: {
  token: string
  step: number
  onFinished: () => Promise<void>
}) {
  const [phase, setPhase] = useState<CallPhase>('idle')
  const [failure, setFailure] = useState<string | null>(null)
  const [lines, setLines] = useState<CallLine[]>([])
  const [speaking, setSpeaking] = useState(false)
  const [muted, setMuted] = useState(false)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const conversation = useRef<VoiceConversation | null>(null)
  const callId = useRef<string | null>(null)
  const conversationId = useRef<string | null>(null)
  const finishing = useRef(false)
  const lineId = useRef(0)
  const finishedRef = useRef(onFinished)
  finishedRef.current = onFinished

  const report = useCallback(
    async (keepalive = false) => {
      if (!callId.current) return
      await trialApi.finish(
        token,
        step,
        { callId: callId.current, conversationId: conversationId.current },
        keepalive,
      )
    },
    [step, token],
  )

  const finish = useCallback(async () => {
    if (finishing.current) return
    finishing.current = true
    setPhase('finishing')
    const live = conversation.current
    conversation.current = null
    conversationId.current ??= live?.getId() ?? null
    await live?.endSession().catch(() => undefined)
    try {
      await report()
      await finishedRef.current()
      setPhase('idle')
    } catch {
      setFailure('connection')
      setPhase('failed')
    } finally {
      finishing.current = false
    }
  }, [report])

  const start = useCallback(async () => {
    setFailure(null)
    setLines([])
    setMuted(false)
    setStartedAt(null)
    setPhase('starting')
    callId.current = null
    conversationId.current = null
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        for (const track of stream.getTracks()) track.stop()
      })
      const started = await trialApi.start(token, step)
      callId.current = started.callId
      const { VoiceConversation: Voice } = await import('@elevenlabs/client')
      conversation.current = await Voice.startSession({
        signedUrl: started.signedUrl,
        overrides: started.overrides,
        customLlmExtraBody: started.customLlmExtraBody,
        onConnect: ({ conversationId: id }) => {
          conversationId.current = id
          setStartedAt(Date.now())
          setPhase('live')
        },
        onDisconnect: () => {
          if (!finishing.current) void finish()
        },
        onMessage: ({ message, source }) => {
          const text = message.trim()
          if (text)
            setLines((previous) => [
              ...previous,
              { id: ++lineId.current, speaker: source === 'user' ? 'candidate' : 'persona', text },
            ])
        },
        onModeChange: ({ mode }) => setSpeaking(mode === 'speaking'),
      })
    } catch (error) {
      if (callId.current) await report().catch(() => undefined)
      setFailure(failureOf(error))
      setPhase('failed')
    }
  }, [finish, report, step, token])

  const toggleMute = useCallback(() => {
    setMuted((previous) => {
      conversation.current?.setMicMuted(!previous)
      return !previous
    })
  }, [])

  useEffect(() => {
    if (phase !== 'live') return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    const leave = () => {
      void report(true).catch(() => undefined)
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', leave)
    }
  }, [phase, report])

  return { phase, failure, lines, speaking, muted, startedAt, start, hangUp: finish, toggleMute }
}
