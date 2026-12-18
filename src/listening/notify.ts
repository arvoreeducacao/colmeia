import type { Person } from '../core/types.js'
import type { SlackDirect } from '../slack/web-api.js'

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

export type Notifier = (person: Person | undefined, text: string) => Promise<void>

export function createNotifier(direct: SlackDirect | undefined | null): Notifier {
  return async (person, text) => {
    if (!direct || !person || person.status === 'offboarded') return
    try {
      const userId = await direct.userByEmail(person.workEmail.toLowerCase())
      if (userId) await direct.direct(userId, { text })
    } catch (error) {
      console.error('listening notice not sent', shortError(error))
    }
  }
}
