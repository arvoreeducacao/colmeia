import { z } from 'zod'
import { serviceAccountTokens } from '../recruiting/channels/google.js'
import type { GoogleDirectoryConfig } from './google.js'

export const DRIVE_ACTIVITY_SCOPE = 'https://www.googleapis.com/auth/admin.reports.audit.readonly'
const ACTIVITY_URL = 'https://admin.googleapis.com/admin/reports/v1/activity/users/all/applications/drive'
const FIELDS = 'nextPageToken,items(id/time,actor/email,events(name,parameters(name,value,boolValue)))'
const WINDOW_MS = 180 * 24 * 60 * 60 * 1000
const MAX_PAGES = 30
const USES = ['edit', 'view'] as const
const NOT_FILES = new Set(['folder', 'shared_drive'])

export type FileUse = {
  id: string
  title: string
  type: string
  lastUsedAt: string
  people: { email: string; uses: number }[]
}

export type DriveUsage = { read(ownerEmail: string): Promise<FileUse[]> }

const pageSchema = z.object({
  nextPageToken: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.object({ time: z.string() }),
        actor: z.object({ email: z.string().optional() }).optional(),
        events: z
          .array(
            z.object({
              name: z.string(),
              parameters: z
                .array(
                  z.object({
                    name: z.string(),
                    value: z.string().optional(),
                    boolValue: z.boolean().optional(),
                  }),
                )
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
})
type Activity = NonNullable<z.infer<typeof pageSchema>['items']>[number]

type Seen = Omit<FileUse, 'people'> & { people: Map<string, number> }

function collect(files: Map<string, Seen>, activity: Activity, owner: string): void {
  const actor = activity.actor?.email?.toLowerCase()
  if (!actor || actor === owner) return
  for (const event of activity.events ?? []) {
    const parameters = new Map((event.parameters ?? []).map((item) => [item.name, item]))
    const id = parameters.get('doc_id')?.value
    const type = parameters.get('doc_type')?.value ?? 'unknown'
    if (!id || NOT_FILES.has(type) || parameters.get('owner_is_shared_drive')?.boolValue) continue
    if (parameters.get('owner')?.value?.toLowerCase() !== owner) continue
    const title = parameters.get('doc_title')?.value ?? ''
    const at = new Date(activity.id.time).toISOString()
    const known = files.get(id)
    const people = known?.people ?? new Map<string, number>()
    people.set(actor, (people.get(actor) ?? 0) + 1)
    const newest = !known || at > known.lastUsedAt
    files.set(id, {
      id,
      type,
      title: newest && title ? title : (known?.title ?? title),
      lastUsedAt: newest ? at : known.lastUsedAt,
      people,
    })
  }
}

export function createDriveUsage(
  config: GoogleDirectoryConfig,
  fetcher: typeof fetch = fetch,
  now: () => Date = () => new Date(),
  timeoutMs = 20_000,
): DriveUsage {
  const tokens = serviceAccountTokens(config.key, fetcher)
  return {
    async read(ownerEmail) {
      const owner = ownerEmail.trim().toLowerCase()
      if (!/^[^\s@,]+@[^\s@,]+$/.test(owner)) throw new Error('the owner of the files has no work e-mail')
      const token = await tokens(config.admin, DRIVE_ACTIVITY_SCOPE)
      const files = new Map<string, Seen>()
      const readUse = async (eventName: string) => {
        let pageToken: string | undefined
        let pages = 0
        do {
          const query = new URLSearchParams({
            eventName,
            filters: `owner==${owner}`,
            startTime: new Date(now().getTime() - WINDOW_MS).toISOString(),
            maxResults: '1000',
            fields: FIELDS,
          })
          if (pageToken) query.set('pageToken', pageToken)
          const response = await fetcher(`${ACTIVITY_URL}?${query}`, {
            headers: { authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(timeoutMs),
          })
          if (!response.ok) throw new Error(`google drive activity failed with status ${response.status}`)
          const page = pageSchema.parse(await response.json())
          for (const activity of page.items ?? []) collect(files, activity, owner)
          pageToken = page.nextPageToken
          pages += 1
        } while (pageToken && pages < MAX_PAGES)
      }
      await Promise.all(USES.map(readUse))
      return [...files.values()]
        .map((file) => ({
          ...file,
          people: [...file.people]
            .map(([email, uses]) => ({ email, uses }))
            .sort((a, b) => b.uses - a.uses || a.email.localeCompare(b.email)),
        }))
        .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
    },
  }
}
