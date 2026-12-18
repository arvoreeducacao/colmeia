import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { runAgentStep } from '../../agents/actions.js'
import { ModelGatewayError } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import {
  FILE_CHUNK_BYTES,
  FileDecryptor,
  FileEncryptor,
  type FileLayout,
  newFileKey,
  type PlainRange,
  sealedSpanOf,
} from '../../security/file-cipher.js'
import {
  AGENT,
  agentReader,
  logFailure,
  type RecruitingContext,
  RecruitingError,
  viewerReader,
} from '../context.js'
import { protectedTermsIn } from '../inclusion.js'
import type { OpeningDraft } from '../types.js'
import type { MeetingRecorder, TranscriptLine } from './client.js'
import type { RecordingObjects } from './objects.js'
import {
  type InterviewReading,
  interviewReadingPrompt,
  interviewReadingSchema,
  interviewReadingSystem,
  readingCorrection,
  readingTexts,
} from './reading.js'

const suggestionText = {
  advance: 'A IA sugere seguir',
  reject: 'A IA sugere reprovar',
  unsure: 'A IA não tem certeza',
} as const

import type { InterviewRecording, InterviewRecordingStore } from './store.js'
import type { AudioTranscriber } from './transcriber.js'

const JOIN_AHEAD_MS = 2 * 60_000
const JOIN_GRACE_MS = 10 * 60_000
const MAX_ATTEMPTS = 10
const MIN_SECONDS_FOR_AUDIO = 120

export type InterviewRecorderDeps = {
  store: InterviewRecordingStore
  recorder: MeetingRecorder
  objects: RecordingObjects
  transcriber: AudioTranscriber | null
  fetch?: typeof fetch
  onRead?: (recording: InterviewRecording, reading: InterviewReading) => Promise<void>
}

export type InterviewMedia = { stream: Readable; size: number; range: PlainRange | null }

const fileContext = (interviewId: string) => `interview:${interviewId}`

export class InterviewRecorder {
  private readonly fetcher: typeof fetch

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly deps: InterviewRecorderDeps,
  ) {
    this.fetcher = deps.fetch ?? fetch
  }

  async tick(): Promise<void> {
    await this.dispatch()
    await this.collect()
  }

  async dispatch(): Promise<void> {
    const { store, recorder } = this.deps
    const now = this.ctx.now().getTime()
    for (const interview of await store.due(new Date(now - JOIN_GRACE_MS), new Date(now + JOIN_AHEAD_MS))) {
      try {
        let meetingUrl = interview.meetingUrl
        if (!meetingUrl) {
          meetingUrl = await this.ctx.deps.calendar.meetingUrl(
            interview.organizerId,
            interview.calendarEventId,
          )
          if (meetingUrl) await store.setMeetingUrl(interview.interviewId, meetingUrl)
        }
        if (!meetingUrl) {
          await store.start(interview.interviewId, {
            botId: null,
            status: 'failed',
            failure: 'no_meeting_link',
          })
          await this.ctx.event(
            interview.applicationId,
            null,
            'interview_not_recorded',
            'A entrevista não tem link do Meet, então o gravador não entrou.',
            { interviewId: interview.interviewId },
          )
          continue
        }
        const { botId } = await recorder.join({
          meetingUrl,
          endsAt: interview.endsAt,
          reference: `interview:${interview.interviewId}`,
        })
        await store.start(interview.interviewId, { botId, status: 'waiting', failure: null })
      } catch (error) {
        logFailure('interview recorder dispatch', interview.interviewId)(error)
      }
    }
  }

  async collect(): Promise<void> {
    for (const recording of await this.deps.store.open()) {
      try {
        await this.advance(recording)
      } catch (error) {
        logFailure('interview recording', recording.interviewId)(error)
        await this.deps.store.update(recording.interviewId, { failedAttempt: true })
        if (recording.attempts + 1 >= MAX_ATTEMPTS) await this.fail(recording, 'save_failed')
      }
    }
  }

  private async fail(recording: InterviewRecording, failure: string): Promise<void> {
    await this.deps.store.update(recording.interviewId, { status: 'failed', failure, finished: true })
    if (recording.botId) {
      await this.deps.recorder
        .erase(recording.botId)
        .then(() => this.deps.store.update(recording.interviewId, { recorderErased: true }))
        .catch(logFailure('interview recorder erase', recording.interviewId))
    }
    await this.ctx.event(
      recording.applicationId,
      null,
      'interview_not_recorded',
      'O gravador não conseguiu gravar a entrevista.',
      { interviewId: recording.interviewId, failure },
    )
  }

  private async advance(recording: InterviewRecording): Promise<void> {
    const { store, recorder } = this.deps
    if (!recording.botId) return this.fail(recording, 'no_bot')
    if (recording.status !== 'saving') {
      const state = await recorder.state(recording.botId)
      if (state.phase === 'failed') return this.fail(recording, state.failure ?? 'unknown')
      if (state.phase === 'erased') return this.fail(recording, 'erased_at_recorder')
      if (state.phase !== 'ended') {
        if (state.phase !== recording.status)
          await store.update(recording.interviewId, { status: state.phase })
        return
      }
      await store.update(recording.interviewId, { status: 'saving', durationSeconds: state.recordedSeconds })
      recording.durationSeconds = state.recordedSeconds ?? recording.durationSeconds
    }
    await this.save(recording)
  }

  private async save(recording: InterviewRecording): Promise<void> {
    const { store, recorder } = this.deps
    const botId = recording.botId as string
    const source = await recorder.recording(botId)
    if (!recording.objectKey && source) await this.copyFile(recording, source.url)
    let lines: TranscriptLine[] | null = recording.hasTranscript
      ? await store.readTranscript(agentReader('interview_reading'), recording)
      : null
    if (lines === null) {
      lines = await recorder.transcript(botId, source?.startedAtMs ?? null)
      const longEnough = (recording.durationSeconds ?? 0) >= MIN_SECONDS_FOR_AUDIO
      if (lines.length === 0 && source && longEnough && this.deps.transcriber) {
        lines = await this.deps.transcriber.transcribe(source.url)
      }
      await store.saveTranscript(recording, lines)
    }
    if (!recording.hasReading && lines.length > 0) await this.read(recording, lines)
    await recorder.erase(botId)
    await store.update(recording.interviewId, { status: 'done', recorderErased: true, finished: true })
    await this.ctx.event(
      recording.applicationId,
      null,
      'interview_recorded',
      lines.length > 0
        ? 'A IA leu a gravação da entrevista e escreveu o resumo e os sinais na ficha.'
        : 'A entrevista foi gravada, mas a gravação não tem fala para a IA ler.',
      { interviewId: recording.interviewId },
    )
  }

  private async copyFile(recording: InterviewRecording, url: string): Promise<void> {
    const response = await this.fetcher(url)
    if (!response.ok || !response.body) throw new Error(`the recording download answered ${response.status}`)
    const fileKey = newFileKey()
    const encryptor = new FileEncryptor(fileKey, fileContext(recording.interviewId))
    const objectKey = `interviews/${recording.interviewId}/${randomUUID()}.sealed`
    const source = Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>)
    source.on('error', (error) => encryptor.destroy(error))
    await this.deps.objects.put(objectKey, source.pipe(encryptor))
    await this.deps.store.saveFile(recording, {
      objectKey,
      sizeBytes: encryptor.size,
      chunkBytes: encryptor.chunkBytes,
      fileKey,
    })
    recording.objectKey = objectKey
  }

  private async read(recording: InterviewRecording, lines: TranscriptLine[]): Promise<void> {
    const loaded = await this.ctx.loadApplication(recording.applicationId)
    if (!loaded) return
    const stage = loaded.opening.stages.find((candidate) => candidate.key === recording.stage)
    const interviewers = await Promise.all(recording.interviewerIds.map((id) => this.ctx.nameOf(id)))
    const prompt = interviewReadingPrompt({
      draft: loaded.opening.draft as OpeningDraft,
      stageName: stage?.name ?? recording.stage,
      interviewers,
      screening: loaded.application.screening,
      lines,
    })
    const step = (correction: string | null) =>
      runAgentStep(this.ctx.deps.gateway, this.ctx.deps.actions, {
        agent: AGENT,
        action: 'interview_reading',
        subjectRef: `application:${recording.applicationId}`,
        recordedInput: {
          interviewId: recording.interviewId,
          lines: lines.length,
          retried: Boolean(correction),
        },
        recordedOutput: (reading) => ({
          signals: reading.signals.length,
          criteria: reading.criteria.length,
          suggestion: reading.verdict.suggestion,
        }),
        call: {
          feature: 'recruiting.interview_reading',
          system: interviewReadingSystem(),
          prompt: correction ? `${prompt}\n\n${correction}` : prompt,
          schema: interviewReadingSchema,
          effort: 'medium',
        },
      })
    try {
      let reading = await step(null)
      const cited = protectedTermsIn(readingTexts(reading))
      if (cited.length) reading = await step(readingCorrection(cited))
      if (protectedTermsIn(readingTexts(reading)).length) return
      await this.deps.store.saveReading(recording, reading)
      recording.hasReading = true
      await this.ctx.event(
        recording.applicationId,
        null,
        'interview_verdict',
        `${suggestionText[reading.verdict.suggestion]} depois de ${stage?.name ?? recording.stage}: ${reading.verdict.reason}`,
        {
          interviewId: recording.interviewId,
          stage: recording.stage,
          suggestion: reading.verdict.suggestion,
          reason: reading.verdict.reason,
        },
      )
      await this.deps
        .onRead?.(recording, reading)
        .catch(logFailure('interview reading news', recording.interviewId))
    } catch (error) {
      if (error instanceof ModelGatewayError && error.code === 'not_configured') return
      throw error
    }
  }

  canOpen(viewer: Viewer, recording: Pick<InterviewRecording, 'interviewerIds'>): boolean {
    return isPeopleTeam(viewer) || recording.interviewerIds.includes(viewer.personId)
  }

  private async requireMedia(viewer: Viewer, interviewId: string): Promise<InterviewRecording> {
    const recording = await this.deps.store.get(interviewId)
    if (!recording) throw new RecruitingError('not_found', 'interview recording not found')
    await this.ctx.requireApplication(viewer, recording.applicationId)
    if (!this.canOpen(viewer, recording)) {
      throw new RecruitingError('forbidden', 'only the people team and the interviewers open the recording')
    }
    return recording
  }

  async recordingSize(viewer: Viewer, interviewId: string): Promise<number> {
    const recording = await this.requireMedia(viewer, interviewId)
    if (!recording.objectKey || recording.sizeBytes === null)
      throw new RecruitingError('not_found', 'no recording')
    return recording.sizeBytes
  }

  async transcript(viewer: Viewer, interviewId: string): Promise<TranscriptLine[]> {
    const recording = await this.requireMedia(viewer, interviewId)
    const lines = await this.deps.store.readTranscript(
      viewerReader(viewer, 'interview_transcript'),
      recording,
    )
    if (lines === null) throw new RecruitingError('not_found', 'no transcript')
    return lines
  }

  async media(viewer: Viewer, interviewId: string, range: PlainRange | null): Promise<InterviewMedia> {
    const recording = await this.requireMedia(viewer, interviewId)
    if (!recording.objectKey || recording.sizeBytes === null)
      throw new RecruitingError('not_found', 'no recording')
    const layout: FileLayout = {
      size: recording.sizeBytes,
      chunkBytes: recording.chunkBytes ?? FILE_CHUNK_BYTES,
    }
    if (range && (range.start > range.end || range.end >= layout.size)) {
      throw new RecruitingError('unprocessable', 'range outside the recording')
    }
    const fileKey = await this.deps.store.readFileKey(viewerReader(viewer, 'interview_recording'), recording)
    if (!fileKey) throw new RecruitingError('not_found', 'no recording')
    const span = range ? sealedSpanOf(layout, range) : undefined
    const sealed = await this.deps.objects.get(recording.objectKey, span)
    const decryptor = new FileDecryptor(fileKey, fileContext(recording.interviewId), layout, range)
    sealed.on('error', (error) => decryptor.destroy(error))
    return { stream: sealed.pipe(decryptor), size: layout.size, range }
  }

  async erase(interviewId: string): Promise<void> {
    const recording = await this.deps.store.get(interviewId)
    if (!recording) return
    if (recording.objectKey) await this.deps.objects.remove(recording.objectKey)
    if (recording.botId && !recording.recorderErasedAt) {
      await this.deps.recorder.erase(recording.botId).catch((error: unknown) => {
        logFailure('interview recorder erase', interviewId)(error)
      })
    }
    await this.deps.store.erase(interviewId)
  }
}
