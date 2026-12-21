import type { ExecutorServiceClient } from './executor-service.js'
import { type AccountReader, type ExternalAccount, executorReadSystemIds } from './types.js'

const consoleUser = /^sql-console:([^:\s]+@[^:\s]+)$/

const emailShape = /^[^@\s:]+@[^@\s:]+\.[^@\s:]+$/

const withConsoleEmail = (account: ExternalAccount): ExternalAccount => {
  const email = account.login?.match(consoleUser)?.[1]?.toLowerCase()
  const emails = account.emails.filter((item) => emailShape.test(item))
  const login = account.login ?? account.emails.find((item) => !emailShape.test(item)) ?? null
  return { ...account, login, emails: email && !emails.includes(email) ? [...emails, email] : emails }
}

export function executorReadersOf(client: ExecutorServiceClient): AccountReader[] {
  return executorReadSystemIds.map((systemId) => ({
    systemId,
    read: async () => (await client.accounts(systemId)).map(withConsoleEmail),
  }))
}
