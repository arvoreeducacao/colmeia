import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { ListeningError } from '../listening/errors.js'
import type { ReadAudit } from '../security/audit.js'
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
  return api
}
