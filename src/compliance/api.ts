import { Readable } from 'node:stream'
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { ListeningError } from '../listening/errors.js'
import type { ReadAudit } from '../security/audit.js'
import type { ComplianceAudio } from './audio.js'
import type { ComplianceStore } from './store.js'
import { CASE_FIELD } from './vault.js'

export type CaseAccess = {
  caseViewer(viewer: Viewer): Promise<{ keyId: string | null; excludedIndex: string } | null>
  caseEnvelope(caseId: string, keyId: string): Promise<string | undefined>
}

const statusOf: Record<string, ContentfulStatusCode> = { not_found: 404, forbidden: 403 }

export class ComplianceCaseService {
  constructor(
    private readonly store: ComplianceStore,
    private readonly access: CaseAccess,
    private readonly audit: ReadAudit,
    readonly audio: ComplianceAudio | null = null,
  ) {}

  private async viewerOf(viewer: Viewer) {
    const access = await this.access.caseViewer(viewer)
    if (!access) throw new ListeningError('forbidden', 'only recipients read cases')
    return access
  }

  async list(viewer: Viewer) {
    const access = await this.viewerOf(viewer)
    const cases = await this.store.list(access.excludedIndex)
    return cases.map((item) => ({ id: item.id, openedOn: item.openedOn, source: item.source }))
  }

  async open(viewer: Viewer, id: string) {
    const access = await this.viewerOf(viewer)
    const item = await this.store.open(id, access.excludedIndex)
    if (!item?.ciphertext) throw new ListeningError('not_found', 'case not found')
    const envelope = access.keyId ? await this.access.caseEnvelope(id, access.keyId) : undefined
    await this.audit.record([
      {
        reader: { personId: viewer.personId, purpose: 'compliance_case' },
        subject: { kind: 'case', id },
        field: CASE_FIELD,
        tier: 'listening',
        allowed: true,
      },
    ])
    return {
      id: item.id,
      openedOn: item.openedOn,
      source: item.source,
      subject: { kind: 'case' as const, id: item.id, field: CASE_FIELD },
      ciphertext: item.ciphertext,
      keyId: access.keyId,
      envelope: envelope ?? null,
      audio: (await this.audio?.summaryOf(id)) ?? null,
    }
  }
}

export function createComplianceApi(service: ComplianceCaseService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof ListeningError) return c.json({ error: error.code }, statusOf[error.code] ?? 400)
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  api.get('/', async (c) => c.json(await service.list(c.get('viewer'))))
  api.get('/:id', async (c) => c.json(await service.open(c.get('viewer'), z.uuid().parse(c.req.param('id')))))
  const audio = service.audio
  if (audio) {
    api.get('/:id/audio', async (c) =>
      c.json(await audio.detail(c.get('viewer'), z.uuid().parse(c.req.param('id')))),
    )
    api.get('/:id/audio/ciphertext', async (c) => {
      const { stream, audio: row } = await audio.download(c.get('viewer'), z.uuid().parse(c.req.param('id')))
      return c.body(Readable.toWeb(stream) as ReadableStream, 200, {
        'content-type': 'application/octet-stream',
        'content-length': String(row.byteSize),
        'cache-control': 'no-store',
      })
    })
    api.post('/:id/audio/envelopes', async (c) =>
      c.json(await audio.share(c.get('viewer'), z.uuid().parse(c.req.param('id')), await c.req.json())),
    )
  }
  return api
}
