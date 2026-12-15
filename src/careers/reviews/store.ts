import type { EmployerReviewAlert } from './types.js'

export type ReviewAlertStore = {
  has(key: string): Promise<boolean>
  add(alert: EmployerReviewAlert): Promise<void>
  recent(limit: number): Promise<EmployerReviewAlert[]>
}

export function createInMemoryReviewAlertStore(): ReviewAlertStore {
  const alerts = new Map<string, EmployerReviewAlert>()
  return {
    async has(key) {
      return alerts.has(key)
    },
    async add(alert) {
      alerts.set(alert.key, alert)
    },
    async recent(limit) {
      return [...alerts.values()].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, limit)
    },
  }
}
