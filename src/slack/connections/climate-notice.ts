import type { Pool } from '../../db/pool.js'
import type { SlackDirect, SlackMessage } from '../web-api.js'

export type SlackClimateNotices = {
  claim(personId: string): Promise<boolean>
  release(personId: string): Promise<void>
}

export class PostgresSlackClimateNotices implements SlackClimateNotices {
  constructor(private readonly pool: Pool) {}

  async claim(personId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO slack_climate_notices (person_id) VALUES ($1)
       ON CONFLICT (person_id) DO NOTHING
       RETURNING person_id`,
      [personId],
    )
    return (rowCount ?? 0) > 0
  }

  async release(personId: string): Promise<void> {
    await this.pool.query('DELETE FROM slack_climate_notices WHERE person_id = $1', [personId])
  }
}

export function createMemorySlackClimateNotices(): SlackClimateNotices & { sent: Set<string> } {
  const sent = new Set<string>()
  return {
    sent,
    async claim(personId) {
      if (sent.has(personId)) return false
      sent.add(personId)
      return true
    },
    async release(personId) {
      sent.delete(personId)
    },
  }
}

export const CLIMATE_NOTICE_FLAG = 'SLACK_CLIMATE_NOTICE'

export const climateNoticeEnabled = (env: Record<string, string | undefined>) =>
  env[CLIMATE_NOTICE_FLAG] === 'send'

type NamedPerson = { name: string; preferredName: string | null }

const firstName = (person: NamedPerson | undefined) =>
  (person?.preferredName ?? person?.name ?? '').trim().split(/\s+/)[0] ?? ''

export function climateNotice(baseUrl: string, person?: NamedPerson): SlackMessage {
  const link = `${baseUrl.replace(/\/$/, '')}/me/slack`
  const name = firstName(person)
  const text = [
    `${name ? `Oi, ${name}.` : 'Oi.'} Você conectou o seu Slack à Colmeia para a leitura de conduta grave, e isso continua igual.`,
    'Agora as suas conversas diretas e os canais públicos em que você está também viram temas de clima do seu time. Os temas juntam 5 pessoas ou mais, sem nome e sem citação, e as conversas com Gente, com a liderança ou com quem administra a Colmeia ficam de fora.',
    `O que a Colmeia lê e o que nunca aparece está no Meu Slack: ${link}`,
  ].join('\n\n')
  return { text }
}

export async function sendClimateNotice(deps: {
  connected: () => Promise<{ personId: string; slackUserId: string }[]>
  notices: SlackClimateNotices
  direct: Pick<SlackDirect, 'direct'>
  people: { getPerson(id: string): Promise<NamedPerson | undefined> }
  baseUrl: string
}): Promise<{ sent: number; failed: number }> {
  const totals = { sent: 0, failed: 0 }
  for (const person of await deps.connected()) {
    if (!(await deps.notices.claim(person.personId))) continue
    try {
      const message = climateNotice(deps.baseUrl, await deps.people.getPerson(person.personId))
      await deps.direct.direct(person.slackUserId, message)
      totals.sent += 1
    } catch {
      await deps.notices.release(person.personId)
      totals.failed += 1
      console.error('slack climate notice failed')
    }
  }
  return totals
}
