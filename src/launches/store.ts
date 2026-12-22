import type { Pool } from '../db/pool.js'

export const launchKeys = [
  'one_on_one_nudges',
  'feedback_confirmation',
  'peer_feedback',
  'weekly_checkin',
  'climate_signals',
  'slack_direct_climate',
] as const
export type LaunchKey = (typeof launchKeys)[number]

export const onByDefault: ReadonlySet<LaunchKey> = new Set(['feedback_confirmation', 'slack_direct_climate'])

export type Launch = {
  key: LaunchKey
  enabled: boolean
  changedBy: string | null
  changedAt: string | null
}

export type Launches = { get(key: LaunchKey): Promise<Launch> }

type LaunchRow = { key: LaunchKey; enabled: boolean; changed_by: string | null; changed_at: Date }

export class LaunchStore implements Launches {
  constructor(private readonly pool: Pool) {}

  async all(): Promise<Launch[]> {
    const { rows } = await this.pool.query<LaunchRow>(
      'SELECT key, enabled, changed_by, changed_at FROM agent_launches',
    )
    return launchKeys.map((key) => {
      const row = rows.find((item) => item.key === key)
      return row
        ? { key, enabled: row.enabled, changedBy: row.changed_by, changedAt: row.changed_at.toISOString() }
        : { key, enabled: onByDefault.has(key), changedBy: null, changedAt: null }
    })
  }

  async get(key: LaunchKey): Promise<Launch> {
    return (await this.all()).find((launch) => launch.key === key) as Launch
  }

  async set(key: LaunchKey, enabled: boolean, changedBy: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO agent_launches (key, enabled, changed_by, changed_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (key) DO UPDATE SET enabled = $2, changed_by = $3, changed_at = now()
       WHERE agent_launches.enabled IS DISTINCT FROM $2`,
      [key, enabled, changedBy],
    )
  }
}

export function fixedLaunches(enabled: Partial<Record<LaunchKey, Partial<Launch>>>): Launches {
  return {
    async get(key) {
      const value = enabled[key]
      return { key, enabled: onByDefault.has(key), changedBy: null, changedAt: null, ...value }
    },
  }
}
