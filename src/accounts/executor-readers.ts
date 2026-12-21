import type { ExecutorServiceClient } from './executor-service.js'
import { type AccountReader, type ExternalAccount, executorReadSystemIds } from './types.js'

const consoleUser = /^sql-console:([^:\s]+@[^:\s]+)$/

const withConsoleEmail = (account: ExternalAccount): ExternalAccount => {
  const email = account.login?.match(consoleUser)?.[1]?.toLowerCase()
  return email && !account.emails.includes(email)
    ? { ...account, emails: [...account.emails, email] }
    : account
}

export function executorReadersOf(client: ExecutorServiceClient): AccountReader[] {
  return executorReadSystemIds.map((systemId) => ({
    systemId,
    read: async () => (await client.accounts(systemId)).map(withConsoleEmail),
  }))
}
