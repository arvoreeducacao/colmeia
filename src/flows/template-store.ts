import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import {
  type FlowDefinition,
  type FlowKind,
  type FlowTemplate,
  type FlowTemplateSummary,
  type FlowTemplateVersion,
  flowDefinitionSchema,
} from './model.js'

type TemplateRow = {
  id: string
  kind: FlowKind
  name: string
  created_at: Date
  archived_at: Date | null
}

type VersionRow = {
  template_id: string
  version: number
  definition: unknown
  saved_by: string | null
  saved_at: Date
  published_by: string | null
  published_at: Date | null
}

const versionFromRow = (row: VersionRow): FlowTemplateVersion => ({
  version: row.version,
  definition: flowDefinitionSchema.parse(row.definition),
  savedBy: row.saved_by,
  savedAt: row.saved_at.toISOString(),
  publishedBy: row.published_by,
  publishedAt: row.published_at?.toISOString() ?? null,
})

export const publishedOf = (template: FlowTemplate): FlowTemplateVersion | undefined =>
  template.versions.find((version) => version.publishedAt !== null)

export const draftOf = (template: FlowTemplate): FlowTemplateVersion | undefined => {
  const latest = template.versions[0]
  return latest && latest.publishedAt === null ? latest : undefined
}

export class DuplicateTemplateName extends Error {
  constructor() {
    super('a template of this kind already has this name')
    this.name = 'DuplicateTemplateName'
  }
}

export class FlowTemplateStore {
  constructor(private readonly pool: Pool) {}

  async list(): Promise<FlowTemplateSummary[]> {
    const { rows } = await this.pool.query<{
      id: string
      kind: FlowKind
      name: string
      published_version: number | null
      draft_version: number | null
      active_requests: string
    }>(
      `SELECT t.id, t.kind, t.name,
         (SELECT max(version) FROM flow_template_versions v WHERE v.template_id = t.id AND v.published_at IS NOT NULL)
           AS published_version,
         (SELECT max(version) FROM flow_template_versions v WHERE v.template_id = t.id AND v.published_at IS NULL
           AND v.version > coalesce((SELECT max(version) FROM flow_template_versions p
             WHERE p.template_id = t.id AND p.published_at IS NOT NULL), 0)) AS draft_version,
         (SELECT count(*) FROM flow_requests r WHERE r.template_id = t.id AND r.closed_at IS NULL) AS active_requests
       FROM flow_templates t WHERE t.archived_at IS NULL ORDER BY t.kind, t.created_at, t.id`,
    )
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      publishedVersion: row.published_version,
      draftVersion: row.draft_version,
      activeRequests: Number(row.active_requests),
    }))
  }

  async get(id: string): Promise<FlowTemplate | undefined> {
    const { rows } = await this.pool.query<TemplateRow>('SELECT * FROM flow_templates WHERE id = $1', [id])
    const row = rows[0]
    if (!row) return undefined
    const versions = await this.pool.query<VersionRow>(
      'SELECT * FROM flow_template_versions WHERE template_id = $1 ORDER BY version DESC',
      [id],
    )
    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      createdAt: row.created_at.toISOString(),
      archivedAt: row.archived_at?.toISOString() ?? null,
      versions: versions.rows.map(versionFromRow),
    }
  }

  async countOfKind(kind: FlowKind): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>(
      'SELECT count(*) FROM flow_templates WHERE kind = $1',
      [kind],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async create(input: {
    kind: FlowKind
    name: string
    definition: FlowDefinition
    createdBy: string | null
    publish?: boolean
  }): Promise<FlowTemplate> {
    const definition = flowDefinitionSchema.parse(input.definition)
    const id = randomUUID()
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('INSERT INTO flow_templates (id, kind, name, created_by) VALUES ($1, $2, $3, $4)', [
        id,
        input.kind,
        input.name.trim(),
        input.createdBy,
      ])
      await client.query(
        `INSERT INTO flow_template_versions (template_id, version, definition, saved_by, published_by, published_at)
         VALUES ($1, 1, $2, $3, $4, $5)`,
        [
          id,
          JSON.stringify(definition),
          input.createdBy,
          input.publish ? input.createdBy : null,
          input.publish ? new Date() : null,
        ],
      )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      if ((error as { code?: string }).code === '23505') throw new DuplicateTemplateName()
      throw error
    } finally {
      client.release()
    }
    return (await this.get(id)) as FlowTemplate
  }

  async saveDraft(id: string, input: FlowDefinition, savedBy: string): Promise<FlowTemplateVersion> {
    const definition = flowDefinitionSchema.parse(input)
    const template = await this.get(id)
    if (!template) throw new Error('template not found')
    const draft = draftOf(template)
    if (draft) {
      const { rows } = await this.pool.query<VersionRow>(
        `UPDATE flow_template_versions SET definition = $3, saved_by = $4, saved_at = now()
         WHERE template_id = $1 AND version = $2 RETURNING *`,
        [id, draft.version, JSON.stringify(definition), savedBy],
      )
      return versionFromRow(rows[0] as VersionRow)
    }
    const { rows } = await this.pool.query<VersionRow>(
      `INSERT INTO flow_template_versions (template_id, version, definition, saved_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [id, (template.versions[0]?.version ?? 0) + 1, JSON.stringify(definition), savedBy],
    )
    return versionFromRow(rows[0] as VersionRow)
  }

  async publish(id: string, publishedBy: string): Promise<FlowTemplateVersion | undefined> {
    const template = await this.get(id)
    const draft = template && draftOf(template)
    if (!draft) return undefined
    const { rows } = await this.pool.query<VersionRow>(
      `UPDATE flow_template_versions SET published_by = $3, published_at = now()
       WHERE template_id = $1 AND version = $2 RETURNING *`,
      [id, draft.version, publishedBy],
    )
    return versionFromRow(rows[0] as VersionRow)
  }

  async archive(id: string): Promise<void> {
    await this.pool.query(
      'UPDATE flow_templates SET archived_at = now() WHERE id = $1 AND archived_at IS NULL',
      [id],
    )
  }

  async publishedOfKind(kind: FlowKind): Promise<{ template: FlowTemplate; version: FlowTemplateVersion }[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      'SELECT id FROM flow_templates WHERE kind = $1 AND archived_at IS NULL ORDER BY created_at, id',
      [kind],
    )
    const found = await Promise.all(rows.map((row) => this.get(row.id)))
    return found.flatMap((template) => {
      const version = template && publishedOf(template)
      return template && version ? [{ template, version }] : []
    })
  }

  async version(id: string, version: number): Promise<FlowTemplateVersion | undefined> {
    const { rows } = await this.pool.query<VersionRow>(
      'SELECT * FROM flow_template_versions WHERE template_id = $1 AND version = $2',
      [id, version],
    )
    return rows[0] ? versionFromRow(rows[0]) : undefined
  }
}
