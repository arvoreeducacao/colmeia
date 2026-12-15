import { parseGlassdoorAlert } from './glassdoor.js'
import type { ReviewAlertNotifier } from './slack.js'
import type { ReviewAlertStore } from './store.js'
import type { EmployerReviewAlert, InboundEmail } from './types.js'

export type ReceiveResult =
  | { status: 'ignored' }
  | { status: 'duplicate'; key: string }
  | { status: 'notified'; alert: EmployerReviewAlert }

export type ReviewAlertService = {
  receive(email: InboundEmail): Promise<ReceiveResult>
}

export function createReviewAlertService(deps: {
  store: ReviewAlertStore
  notifier: ReviewAlertNotifier
}): ReviewAlertService {
  return {
    async receive(email) {
      const alert = parseGlassdoorAlert(email)
      if (!alert) return { status: 'ignored' }
      if (await deps.store.has(alert.key)) return { status: 'duplicate', key: alert.key }
      await deps.notifier.notify(alert)
      await deps.store.add(alert)
      return { status: 'notified', alert }
    },
  }
}
