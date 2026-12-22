import { parseGlassdoorAlert } from './glassdoor.js'
import type { ReviewAlertNotifier } from './slack.js'
import type { ReviewAlertStore } from './store.js'
import type { EmployerReviewAlert, InboundEmail } from './types.js'

export type ReceiveResult =
  | { status: 'ignored' }
  | { status: 'duplicate'; key: string }
  | { status: 'stored'; alert: EmployerReviewAlert }
  | { status: 'notified'; alert: EmployerReviewAlert }

export type ReviewAlertService = {
  receive(email: InboundEmail): Promise<ReceiveResult>
}

export function createReviewAlertService(deps: {
  store: ReviewAlertStore
  notifier: ReviewAlertNotifier | null
}): ReviewAlertService {
  return {
    async receive(email) {
      const alert = parseGlassdoorAlert(email)
      if (!alert) return { status: 'ignored' }
      const { alerted } = await deps.store.add(alert)
      if (alerted) return { status: 'duplicate', key: alert.key }
      if (!deps.notifier) return { status: 'stored', alert }
      await deps.notifier.notify(alert)
      await deps.store.markAlerted(alert.key)
      return { status: 'notified', alert }
    },
  }
}
