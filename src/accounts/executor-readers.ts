import type { ExecutorServiceClient } from './executor-service.js'
import { type AccountReader, executorReadSystemIds } from './types.js'

export function executorReadersOf(client: ExecutorServiceClient): AccountReader[] {
  return executorReadSystemIds.map((systemId) => ({ systemId, read: () => client.accounts(systemId) }))
}
