import type { EmployerReviewAlert } from './types.js'

export type ReviewAlertStore = {
  add(alert: EmployerReviewAlert): Promise<{ alerted: boolean }>
  markAlerted(key: string): Promise<void>
}

export type InMemoryReviewAlertStore = ReviewAlertStore & {
  recent(limit: number): Promise<EmployerReviewAlert[]>
}

export function createInMemoryReviewAlertStore(): InMemoryReviewAlertStore {
  const alerts = new Map<string, EmployerReviewAlert>()
  const alerted = new Set<string>()
  return {
    async add(alert) {
      if (!alerts.has(alert.key)) alerts.set(alert.key, alert)
      return { alerted: alerted.has(alert.key) }
    },
    async markAlerted(key) {
      alerted.add(key)
    },
    async recent(limit) {
      return [...alerts.values()].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, limit)
    },
  }
}
