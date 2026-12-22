CREATE TABLE audit_copy_state (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  active boolean NOT NULL DEFAULT false,
  started_at timestamptz
);

INSERT INTO audit_copy_state DEFAULT VALUES;

CREATE TABLE audit_copy_queue (
  id bigserial PRIMARY KEY,
  source text NOT NULL,
  change text NOT NULL CHECK (change IN ('snapshot', 'insert', 'update', 'delete', 'truncate')),
  record jsonb NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE audit_copy_sources (
  source text PRIMARY KEY,
  columns text[] NOT NULL
);

INSERT INTO audit_copy_sources (source, columns) VALUES
  ('read_audit', '{id,viewer_id,agent,subject_kind,subject_id,field,tier,purpose,allowed,read_at}'),
  ('agent_actions', '{id,agent,action,subject_ref,occurred_at}'),
  ('flow_approvals', '{id,flow,point,subject_ref,decision,decided_by,decided_at}'),
  ('person_roles', '{person_id,role,granted_at}'),
  ('access_grants', '{id,person_id,system_id,source,status,granted_at,revoked_at}'),
  ('access_revocation_approvals', '{person_id,approved_by,approved_at}'),
  ('recruiting_application_events', '{id,application_id,type,actor_id,occurred_at}'),
  ('listening_recipient_changes', '{id,person_id,change,changed_by,changed_at,approved_by}'),
  ('listening_recipient_requests', '{id,person_id,requested_by,created_at,status,closed_by,closed_at}'),
  ('listening_recipient_approvals', '{request_id,admin_id,approved_at}');

CREATE FUNCTION audit_copy_pick(row_data jsonb, columns text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(row_data) WHERE key = ANY (columns)
$$;

CREATE FUNCTION audit_copy_enqueue() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  picked text[];
  row_data jsonb := '{}'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM audit_copy_state WHERE active) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    row_data := to_jsonb(OLD);
  ELSIF TG_OP IN ('INSERT', 'UPDATE') THEN
    row_data := to_jsonb(NEW);
  END IF;
  SELECT columns INTO picked FROM audit_copy_sources WHERE source = TG_TABLE_NAME;
  INSERT INTO audit_copy_queue (source, change, record)
  VALUES (TG_TABLE_NAME, lower(TG_OP), audit_copy_pick(row_data, picked));
  RETURN NULL;
END
$$;

DO $$
DECLARE
  watched text;
BEGIN
  FOR watched IN SELECT source FROM audit_copy_sources LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_copy_rows AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_copy_enqueue()',
      watched
    );
    EXECUTE format(
      'CREATE TRIGGER audit_copy_truncate AFTER TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION audit_copy_enqueue()',
      watched
    );
  END LOOP;
END
$$;
