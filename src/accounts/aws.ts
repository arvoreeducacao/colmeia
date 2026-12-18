import { IdentitystoreClient, ListUsersCommand, type User } from '@aws-sdk/client-identitystore'
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts'
import type { AccountReader, ExternalAccount } from './types.js'

export type AwsIdentityConfig = { identityStoreId: string; region: string; roleArn: string | null }

type Credentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; expiration?: Date }

export function assumedRole(roleArn: string, region: string, sts = new STSClient({ region })) {
  let cached: Credentials | undefined
  return async (): Promise<Credentials> => {
    if (cached?.expiration && cached.expiration.getTime() > Date.now() + 5 * 60_000) return cached
    const { Credentials: issued } = await sts.send(
      new AssumeRoleCommand({
        RoleArn: roleArn,
        RoleSessionName: 'colmeia-access-reader',
        DurationSeconds: 3600,
      }),
    )
    if (!issued?.AccessKeyId || !issued.SecretAccessKey)
      throw new Error('aws assume role returned no credentials')
    cached = {
      accessKeyId: issued.AccessKeyId,
      secretAccessKey: issued.SecretAccessKey,
      sessionToken: issued.SessionToken,
      expiration: issued.Expiration,
    }
    return cached
  }
}

export function accountOf(user: User): ExternalAccount {
  const emails = (user.Emails ?? [])
    .slice()
    .sort((a, b) => Number(Boolean(b.Primary)) - Number(Boolean(a.Primary)))
    .flatMap((email) => (email.Value ? [email.Value] : []))
  const formatted = [user.Name?.GivenName, user.Name?.FamilyName].filter(Boolean).join(' ')
  return {
    id: user.UserId,
    emails: emails.length > 0 ? emails : user.UserName?.includes('@') ? [user.UserName] : [],
    name: user.DisplayName || user.Name?.Formatted || formatted || null,
    login: user.UserName ?? null,
    active: user.UserStatus !== 'DISABLED',
  }
}

export function createAwsReader(
  config: AwsIdentityConfig,
  client: Pick<IdentitystoreClient, 'send'> = new IdentitystoreClient({
    region: config.region,
    ...(config.roleArn ? { credentials: assumedRole(config.roleArn, config.region) } : {}),
  }),
): AccountReader {
  return {
    systemId: 'aws',
    async read() {
      const accounts: ExternalAccount[] = []
      let nextToken: string | undefined
      do {
        const page = await client.send(
          new ListUsersCommand({
            IdentityStoreId: config.identityStoreId,
            MaxResults: 100,
            NextToken: nextToken,
          }),
        )
        for (const user of page.Users ?? []) accounts.push(accountOf(user))
        nextToken = page.NextToken
      } while (nextToken)
      return accounts
    },
  }
}
