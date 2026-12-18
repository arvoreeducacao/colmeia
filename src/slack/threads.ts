import type { Pool } from '../db/pool.js'

export type SlackThread = {
  subjectRef: string
  channel: string
  threadTs: string
  slackUser: string
  personId: string
  notifiedStatus: string | null
}

type ThreadRow = {
  subject_ref: string
  channel: string
  thread_ts: string
  slack_user: string
  person_id: string
  notified_status: string | null
}

const threadFromRow = (row: ThreadRow): SlackThread => ({
  subjectRef: row.subject_ref,
  channel: row.channel,
  threadTs: row.thread_ts,
  slackUser: row.slack_user,
  personId: row.person_id,
  notifiedStatus: row.notified_status,
})

export class SlackThreads {
  constructor(private readonly pool: Pool) {}

  async link(thread: SlackThread): Promise<void> {
    await this.pool.query(
      `INSERT INTO flow_slack_threads (subject_ref, channel, thread_ts, slack_user, person_id, notified_status)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (subject_ref) DO NOTHING`,
      [
        thread.subjectRef,
        thread.channel,
        thread.threadTs,
        thread.slackUser,
        thread.personId,
        thread.notifiedStatus,
      ],
    )
  }

  async byThread(channel: string, threadTs: string): Promise<SlackThread | undefined> {
    const { rows } = await this.pool.query<ThreadRow>(
      'SELECT * FROM flow_slack_threads WHERE channel = $1 AND thread_ts = $2',
      [channel, threadTs],
    )
    return rows[0] ? threadFromRow(rows[0]) : undefined
  }

  async latest(channel: string, slackUser: string): Promise<SlackThread | undefined> {
    const { rows } = await this.pool.query<ThreadRow>(
      `SELECT * FROM flow_slack_threads WHERE channel = $1 AND slack_user = $2
       ORDER BY created_at DESC LIMIT 1`,
      [channel, slackUser],
    )
    return rows[0] ? threadFromRow(rows[0]) : undefined
  }

  async bySubject(subjectRef: string): Promise<SlackThread | undefined> {
    const { rows } = await this.pool.query<ThreadRow>(
      'SELECT * FROM flow_slack_threads WHERE subject_ref = $1',
      [subjectRef],
    )
    return rows[0] ? threadFromRow(rows[0]) : undefined
  }

  async list(prefix: string): Promise<SlackThread[]> {
    const { rows } = await this.pool.query<ThreadRow>(
      `SELECT * FROM flow_slack_threads WHERE subject_ref LIKE $1 AND notified_status IS DISTINCT FROM 'closed'
       ORDER BY created_at`,
      [`${prefix}%`],
    )
    return rows.map(threadFromRow)
  }

  async unlink(subjectRef: string): Promise<void> {
    await this.pool.query('DELETE FROM flow_slack_threads WHERE subject_ref = $1', [subjectRef])
  }

  async claim(thread: Omit<SlackThread, 'channel' | 'threadTs'>): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO flow_slack_threads (subject_ref, channel, thread_ts, slack_user, person_id, notified_status)
       VALUES ($1, 'claim', $1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [thread.subjectRef, thread.slackUser, thread.personId, thread.notifiedStatus],
    )
    return (result.rowCount ?? 0) > 0
  }

  async place(subjectRef: string, channel: string, threadTs: string): Promise<void> {
    await this.pool.query(
      'UPDATE flow_slack_threads SET channel = $2, thread_ts = $3 WHERE subject_ref = $1',
      [subjectRef, channel, threadTs],
    )
  }

  async markNotified(subjectRef: string, status: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE flow_slack_threads SET notified_status = $2
       WHERE subject_ref = $1 AND notified_status IS DISTINCT FROM $2`,
      [subjectRef, status],
    )
    return (result.rowCount ?? 0) > 0
  }
}
