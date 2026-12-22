import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createDriveUsage, DRIVE_ACTIVITY_SCOPE } from './google-files.js'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const config = {
  key: {
    client_email: 'reader@example.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  },
  admin: 'admin@example.com',
  customer: 'my_customer',
}

const use = (actor: string, time: string, file: Record<string, string>, inSharedDrive = false) => ({
  id: { time },
  actor: { email: actor },
  events: [
    {
      name: 'view',
      parameters: [
        ...Object.entries({ owner: 'leaver@example.com', doc_type: 'document', ...file }).map(
          ([name, value]) => ({ name, value }),
        ),
        { name: 'owner_is_shared_drive', boolValue: inSharedDrive },
      ],
    },
  ],
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('the files other people use', () => {
  it('groups the use by file and leaves out folders, shared drives and the owner', async () => {
    const asked: URL[] = []
    const fetcher = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (url.hostname === 'oauth2.googleapis.com') {
        const assertion = new URLSearchParams(String(init?.body)).get('assertion') ?? ''
        const claims = JSON.parse(Buffer.from(assertion.split('.')[1] ?? '', 'base64url').toString())
        expect(claims).toMatchObject({ sub: 'admin@example.com', scope: DRIVE_ACTIVITY_SCOPE })
        return json({ access_token: 'token', expires_in: 3600 })
      }
      asked.push(url)
      if (url.searchParams.get('eventName') === 'edit')
        return json({
          items: [
            use('ana@example.com', '2026-12-20T10:00:00.000Z', { doc_id: 'plan', doc_title: 'Plano novo' }),
          ],
        })
      if (!url.searchParams.get('pageToken'))
        return json({
          nextPageToken: 'next',
          items: [
            use('ana@example.com', '2026-12-01T10:00:00.000Z', { doc_id: 'plan', doc_title: 'Plano' }),
            use('leaver@example.com', '2026-12-21T10:00:00.000Z', { doc_id: 'mine', doc_title: 'Só meu' }),
            use('ana@example.com', '2026-12-02T10:00:00.000Z', { doc_id: 'dir', doc_type: 'folder' }),
          ],
        })
      return json({
        items: [
          use('bia@example.com', '2026-12-03T10:00:00.000Z', { doc_id: 'plan', doc_title: 'Plano' }),
          use('bia@example.com', '2026-12-03T10:00:00.000Z', { doc_id: 'team' }, true),
          use('bia@example.com', '2026-12-04T10:00:00.000Z', { doc_id: 'other', owner: 'x@example.com' }),
        ],
      })
    }) as typeof fetch
    const usage = createDriveUsage(config, fetcher, () => new Date('2026-12-22T00:00:00Z'))
    expect(await usage.read('Leaver@example.com')).toEqual([
      {
        id: 'plan',
        title: 'Plano novo',
        type: 'document',
        lastUsedAt: '2026-12-20T10:00:00.000Z',
        people: [
          { email: 'ana@example.com', uses: 2 },
          { email: 'bia@example.com', uses: 1 },
        ],
      },
    ])
    expect(asked).toHaveLength(3)
    expect(asked[0]?.searchParams.get('filters')).toBe('owner==leaver@example.com')
    expect(asked[0]?.searchParams.get('startTime')).toBe('2026-06-25T00:00:00.000Z')
  })

  it('fails when Google refuses, and never asks with a strange address', async () => {
    const fetcher = (async (input: string | URL) =>
      String(input).includes('oauth2')
        ? json({ access_token: 'token', expires_in: 3600 })
        : json({}, 403)) as typeof fetch
    const usage = createDriveUsage(config, fetcher)
    await expect(usage.read('leaver@example.com')).rejects.toThrow('403')
    await expect(usage.read('a@example.com,doc_id==1')).rejects.toThrow('no work e-mail')
  })
})
