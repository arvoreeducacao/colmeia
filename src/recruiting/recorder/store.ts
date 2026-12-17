import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { TranscriptLine } from './client.js'
import { type InterviewReading, interviewReadingSchema } from './reading.js'

export const recordingStatuses = ['waiting', 'recording', 'saving', 'done', 'failed'] as const
export type RecordingStatus = (typeof recordingStatuses)[number]

export type InterviewRecording = {
  interviewId: string
  applicationId: string
  candidateId: string
  openingId: string
  stage: string
  startsAt: string
  endsAt: string
  interviewerIds: string[]
  botId: string | null
  status: RecordingStatus
  failure: string | null
  attempts: number
  objectKey: string | null
  sizeBytes: number | null
  chunkBytes: number | null
  durationSeconds: number | null
  hasTranscript: boolean
  hasReading: boolean
  recorderErasedAt: string | null
  finishedAt: string | null
}

export type DueInterview = {
  interviewId: string
  applicationId: string
  candidateId: string
  organizerId: string
  calendarEventId: string
  meetingUrl: string | null
  endsAt: string
}

type RecordingRow = {
  interview_id: string
  application_id: string
  candidate_id: string
  opening_id: string
  stage: string
  starts_at: Date
  ends_at: Date
  interviewer_ids: string[]
  bot_id: string | null
  status: RecordingStatus
  failure: string | null
  attempts: number
  object_key: string | null
  size_bytes: string | null
  chunk_bytes: number | null
  duration_seconds: number | null
  has_transcript: boolean
  has_reading: boolean
  recorder_erased_at: Date | null
  finished_at: Date | null
}

const recordingColumns = `r.interview_id, i.application_id, a.candidate_id, a.opening_id, i.stage, i.starts_at, i.ends_at,
  i.interviewer_ids, r.bot_id, r.status, r.failure, r.attempts, r.object_key, r.size_bytes, r.chunk_bytes,
  r.duration_seconds, r.transcript IS NOT NULL AS has_transcript, r.reading IS NOT NULL AS has_reading,
  r.recorder_erased_at, r.finished_at`

const recordingJoin = `recruiting_interview_recordings r
  JOIN recruiting_interviews i ON i.id = r.interview_id
  JOIN recruiting_applications a ON a.id = i.application_id`

const fromRow = (row: RecordingRow): InterviewRecording => ({
  interviewId: row.interview_id,
  applicationId: row.application_id,
  candidateId: row.candidate_id,
  openingId: row.opening_id,
  stage: row.stage,
  startsAt: row.starts_at.toISOString(),
  endsAt: row.ends_at.toISOString(),
  interviewerIds: row.interviewer_ids,
  botId: row.bot_id,
  status: row.status,
  failure: row.failure,
  attempts: row.attempts,
  objectKey: row.object_key,
  sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
  chunkBytes: row.chunk_bytes,
  durationSeconds: row.duration_seconds,
  hasTranscript: row.has_transcript,
  hasReading: row.has_reading,
  recorderErasedAt: row.recorder_erased_at?.toISOString() ?? null,
  finishedAt: row.finished_at?.toISOString() ?? null,
})

type SealedField = 'interview_transcript' | 'interview_reading' | 'interview_file_key'

const sealedRef = (
  recording: Pick<InterviewRecording, 'candidateId' | 'interviewId'>,
  field: SealedField,
): SealedRef => ({
  subject: { kind: 'candidate', id: recording.candidateId },
  field,
  tier: 'personal',
  scope: recording.interviewId,
})

export class InterviewRecordingStore {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  async due(from: Date, to: Date): Promise<DueInterview[]> {
    const { rows } = await this.pool.query<{
      id: string
      application_id: string
      candidate_id: string
      requested_by: string
      calendar_event_id: string
      meeting_url: string | null
      ends_at: Date
    }>(
      `SELECT i.id, i.application_id, a.candidate_id, o.requested_by, i.calendar_event_id, i.meeting_url, i.ends_at
       FROM recruiting_interviews i
       JOIN recruiting_applications a ON a.id = i.application_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       WHERE i.status = 'scheduled' AND a.status = 'active'
         AND i.starts_at >= $1 AND i.starts_at <= $2
         AND NOT EXISTS (SELECT 1 FROM recruiting_interview_recordings r WHERE r.interview_id = i.id)
       ORDER BY i.starts_at
       LIMIT 10`,
      [from, to],
    )
    return rows.map((row) => ({
      interviewId: row.id,
      applicationId: row.application_id,
      candidateId: row.candidate_id,
      organizerId: row.requested_by,
      calendarEventId: row.calendar_event_id,
      meetingUrl: row.meeting_url,
      endsAt: row.ends_at.toISOString(),
    }))
  }

  async setMeetingUrl(interviewId: string, meetingUrl: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_interviews SET meeting_url = $2 WHERE id = $1', [
      interviewId,
      meetingUrl,
    ])
  }

  async start(
    interviewId: string,
    input: { botId: string | null; status: RecordingStatus; failure: string | null },
  ) {
    const { rowCount } = await this.pool.query(
      `INSERT INTO recruiting_interview_recordings (interview_id, bot_id, status, failure, finished_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $3 = 'failed' THEN now() END)
       ON CONFLICT (interview_id) DO NOTHING`,
      [interviewId, input.botId, input.status, input.failure],
    )
    return rowCount === 1
  }

  async open(): Promise<InterviewRecording[]> {
    const { rows } = await this.pool.query<RecordingRow>(
      `SELECT ${recordingColumns} FROM ${recordingJoin}
       WHERE r.status IN ('waiting', 'recording', 'saving') ORDER BY i.starts_at`,
    )
    return rows.map(fromRow)
  }

  async get(interviewId: string): Promise<InterviewRecording | undefined> {
    const { rows } = await this.pool.query<RecordingRow>(
      `SELECT ${recordingColumns} FROM ${recordingJoin} WHERE r.interview_id = $1`,
      [interviewId],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async ofApplication(applicationId: string): Promise<InterviewRecording[]> {
    const { rows } = await this.pool.query<RecordingRow>(
      `SELECT ${recordingColumns} FROM ${recordingJoin} WHERE i.application_id = $1 ORDER BY i.starts_at`,
      [applicationId],
    )
    return rows.map(fromRow)
  }

  async ofCandidate(candidateId: string): Promise<InterviewRecording[]> {
    const { rows } = await this.pool.query<RecordingRow>(
      `SELECT ${recordingColumns} FROM ${recordingJoin} WHERE a.candidate_id = $1`,
      [candidateId],
    )
    return rows.map(fromRow)
  }

  async update(
    interviewId: string,
    patch: Partial<{
      status: RecordingStatus
      failure: string | null
      durationSeconds: number | null
      recorderErased: boolean
      finished: boolean
      failedAttempt: boolean
    }>,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_interview_recordings SET
         status = COALESCE($2, status),
         failure = CASE WHEN $3 THEN $4 ELSE failure END,
         duration_seconds = COALESCE($5, duration_seconds),
         recorder_erased_at = CASE WHEN $6 THEN now() ELSE recorder_erased_at END,
         finished_at = CASE WHEN $7 THEN now() ELSE finished_at END,
         attempts = attempts + CASE WHEN $8 THEN 1 ELSE 0 END,
         updated_at = now()
       WHERE interview_id = $1`,
      [
        interviewId,
        patch.status ?? null,
        'failure' in patch,
        patch.failure ?? null,
        patch.durationSeconds ?? null,
        patch.recorderErased ?? false,
        patch.finished ?? false,
        patch.failedAttempt ?? false,
      ],
    )
  }

  async saveFile(
    recording: InterviewRecording,
    input: { objectKey: string; sizeBytes: number; chunkBytes: number; fileKey: Buffer },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_interview_recordings
       SET object_key = $2, size_bytes = $3, chunk_bytes = $4, file_key = $5, updated_at = now()
       WHERE interview_id = $1`,
      [
        recording.interviewId,
        input.objectKey,
        input.sizeBytes,
        input.chunkBytes,
        await this.vault.seal(sealedRef(recording, 'interview_file_key'), input.fileKey.toString('base64')),
      ],
    )
  }

  async saveTranscript(recording: InterviewRecording, lines: TranscriptLine[]): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_interview_recordings SET transcript = $2, updated_at = now() WHERE interview_id = $1',
      [
        recording.interviewId,
        await this.vault.seal(sealedRef(recording, 'interview_transcript'), JSON.stringify(lines)),
      ],
    )
  }

  async saveReading(recording: InterviewRecording, reading: InterviewReading): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_interview_recordings SET reading = $2, updated_at = now() WHERE interview_id = $1',
      [
        recording.interviewId,
        await this.vault.seal(sealedRef(recording, 'interview_reading'), JSON.stringify(reading)),
      ],
    )
  }

  private async sealedValue(
    reader: Reader,
    recording: InterviewRecording,
    field: SealedField,
    column: string,
  ) {
    const { rows } = await this.pool.query<{ value: string | null }>(
      `SELECT ${column} AS value FROM recruiting_interview_recordings WHERE interview_id = $1`,
      [recording.interviewId],
    )
    const sealed = rows[0]?.value ?? null
    if (sealed === null) return null
    return this.vault.readOne(reader, { ...sealedRef(recording, field), sealed })
  }

  async readTranscript(reader: Reader, recording: InterviewRecording): Promise<TranscriptLine[] | null> {
    const value = await this.sealedValue(reader, recording, 'interview_transcript', 'transcript')
    return value === null ? null : (JSON.parse(value) as TranscriptLine[])
  }

  async readReading(reader: Reader, recording: InterviewRecording): Promise<InterviewReading | null> {
    const value = await this.sealedValue(reader, recording, 'interview_reading', 'reading')
    return value === null ? null : interviewReadingSchema.parse(JSON.parse(value))
  }

  async readFileKey(reader: Reader, recording: InterviewRecording): Promise<Buffer | null> {
    const value = await this.sealedValue(reader, recording, 'interview_file_key', 'file_key')
    return value === null ? null : Buffer.from(value, 'base64')
  }

  async erase(interviewId: string): Promise<void> {
    await this.pool.query('DELETE FROM recruiting_interview_recordings WHERE interview_id = $1', [
      interviewId,
    ])
  }
}
