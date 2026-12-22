type FieldKind = 'id' | 'ids' | 'time' | 'code' | 'ref' | 'flag'

export const auditFields: Record<string, Record<string, FieldKind>> = {
  read_audit: {
    viewer_id: 'id',
    agent: 'code',
    subject_kind: 'code',
    subject_id: 'id',
    field: 'code',
    tier: 'code',
    purpose: 'code',
    allowed: 'flag',
    read_at: 'time',
  },
  agent_actions: { id: 'id', agent: 'code', action: 'code', subject_ref: 'ref', occurred_at: 'time' },
  flow_approvals: {
    id: 'id',
    flow: 'code',
    point: 'code',
    subject_ref: 'ref',
    decision: 'code',
    decided_by: 'id',
    decided_at: 'time',
  },
  person_roles: { person_id: 'id', role: 'code', granted_at: 'time' },
  access_grants: {
    id: 'id',
    person_id: 'id',
    system_id: 'code',
    source: 'code',
    status: 'code',
    granted_at: 'time',
    revoked_at: 'time',
  },
  access_revocation_approvals: { person_id: 'id', approved_by: 'id', approved_at: 'time' },
  recruiting_application_events: {
    id: 'id',
    application_id: 'id',
    type: 'code',
    actor_id: 'id',
    occurred_at: 'time',
  },
  listening_recipient_changes: {
    id: 'id',
    person_id: 'id',
    change: 'code',
    changed_by: 'id',
    changed_at: 'time',
    approved_by: 'ids',
  },
  listening_recipient_requests: {
    id: 'id',
    kind: 'code',
    person_id: 'id',
    requested_by: 'id',
    created_at: 'time',
    status: 'code',
    closed_by: 'id',
    closed_at: 'time',
  },
  listening_recipient_approvals: { request_id: 'id', admin_id: 'id', approved_at: 'time' },
  listening_recovery_holder: { person_id: 'id', set_by: 'id', set_at: 'time' },
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const CODE = /^[\w:.-]{1,80}$/
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)$/
const PHONE_REF = /^whatsapp:/

const matches = (pattern: RegExp) => (value: unknown) => typeof value === 'string' && pattern.test(value)

const valid: Record<FieldKind, (value: unknown) => boolean> = {
  id: matches(UUID),
  ids: (value) => Array.isArray(value) && value.every(matches(UUID)),
  time: matches(TIME),
  code: matches(CODE),
  ref: matches(CODE),
  flag: (value) => typeof value === 'boolean',
}

export function auditRecordOf(
  source: string,
  record: Readonly<Record<string, unknown>>,
): Record<string, unknown> | null {
  const fields = Object.hasOwn(auditFields, source) ? auditFields[source] : undefined
  if (!fields) return null
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([name]) => Object.hasOwn(record, name))
      .map(([name, kind]) => {
        const value = record[name]
        if (value === null) return [name, null]
        if (kind === 'ref' && typeof value === 'string' && PHONE_REF.test(value)) return [name, 'whatsapp']
        return [name, valid[kind](value) ? value : 'other']
      }),
  )
}
