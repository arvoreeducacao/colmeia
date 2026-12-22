import { z } from 'zod'
import { type ServiceAccountKey, serviceAccountTokens } from '../recruiting/channels/google.js'
import { federatedGoogleToken, type GoogleFederationConfig } from './google-federation.js'
import { type AccountReader, type ExternalAccount, readerError } from './types.js'

export const DIRECTORY_SCOPE = 'https://www.googleapis.com/auth/admin.directory.user.readonly'
const USERS_URL = 'https://admin.googleapis.com/admin/directory/v1/users'
const FIELDS =
  'nextPageToken,users(id,primaryEmail,aliases,name/fullName,suspended,archived,thumbnailPhotoUrl,creationTime,organizations(title,primary))'

const pageSchema = z.object({
  nextPageToken: z.string().optional(),
  users: z
    .array(
      z.object({
        id: z.string(),
        primaryEmail: z.string(),
        aliases: z.array(z.string()).optional(),
        name: z.object({ fullName: z.string().optional() }).optional(),
        suspended: z.boolean().optional(),
        archived: z.boolean().optional(),
        thumbnailPhotoUrl: z.string().optional(),
        creationTime: z.string().optional(),
        organizations: z
          .array(z.object({ title: z.string().optional(), primary: z.boolean().optional() }))
          .optional(),
      }),
    )
    .optional(),
})

const titleOf = (organizations: { title?: string; primary?: boolean }[]) =>
  (organizations.find((item) => item.primary && item.title) ?? organizations.find((item) => item.title))
    ?.title ?? null

export type GoogleDirectoryConfig = { admin: string; customer: string } & (
  | { key: ServiceAccountKey }
  | { federation: GoogleFederationConfig }
)

function directoryToken(config: GoogleDirectoryConfig, fetcher: typeof fetch): () => Promise<string> {
  if ('federation' in config) return federatedGoogleToken(config.federation, DIRECTORY_SCOPE, fetcher)
  const tokens = serviceAccountTokens(config.key, fetcher)
  return () => tokens(config.admin, DIRECTORY_SCOPE)
}

export function createGoogleReader(
  config: GoogleDirectoryConfig,
  fetcher: typeof fetch = fetch,
  timeoutMs = 20_000,
): AccountReader {
  const directory = directoryToken(config, fetcher)
  return {
    systemId: 'google',
    async read() {
      const token = await directory()
      const accounts: ExternalAccount[] = []
      let pageToken: string | undefined
      do {
        const query = new URLSearchParams({ customer: config.customer, maxResults: '500', fields: FIELDS })
        if (pageToken) query.set('pageToken', pageToken)
        const response = await fetcher(`${USERS_URL}?${query}`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) throw readerError('google', 'users.list', response.status)
        const page = pageSchema.parse(await response.json())
        for (const user of page.users ?? []) {
          accounts.push({
            id: user.id,
            emails: [user.primaryEmail, ...(user.aliases ?? [])],
            name: user.name?.fullName ?? null,
            login: null,
            active: !user.suspended && !user.archived,
            photoUrl: user.thumbnailPhotoUrl ?? null,
            title: titleOf(user.organizations ?? []),
            createdAt: user.creationTime ?? null,
          })
        }
        pageToken = page.nextPageToken
      } while (pageToken)
      return accounts
    },
  }
}
