UPDATE audit_copy_sources
SET columns = '{viewer_id,agent,subject_kind,subject_id,field,tier,purpose,allowed,read_at}'
WHERE source = 'read_audit';

UPDATE audit_copy_sources
SET columns = '{id,kind,person_id,requested_by,created_at,status,closed_by,closed_at}'
WHERE source = 'listening_recipient_requests';

INSERT INTO audit_copy_sources (source, columns) VALUES
  ('listening_recovery_holder', '{person_id,set_by,set_at}');

CREATE FUNCTION audit_copy_allows(source text, row_data jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE source
    WHEN 'read_audit' THEN
      (coalesce(row_data ->> 'subject_kind', '') <> 'report' AND coalesce(row_data ->> 'tier', '') <> 'listening')
      OR EXISTS (
        SELECT 1 FROM person_roles r
        WHERE r.role = 'listening_recipient' AND r.person_id::text = row_data ->> 'viewer_id'
      )
      OR EXISTS (
        SELECT 1 FROM listening_recipient_changes c WHERE c.person_id::text = row_data ->> 'viewer_id'
      )
    WHEN 'agent_actions' THEN
      coalesce(row_data ->> 'action', '') <> 'request_kind'
      AND coalesce(row_data ->> 'subject_ref', '') !~* 'listening'
    WHEN 'flow_approvals' THEN
      coalesce(row_data ->> 'subject_ref', '') !~* 'listening'
    ELSE true
  END
$$;

CREATE OR REPLACE FUNCTION audit_copy_enqueue() RETURNS trigger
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
  IF TG_OP <> 'TRUNCATE' AND NOT audit_copy_allows(TG_TABLE_NAME, row_data) THEN
    RETURN NULL;
  END IF;
  SELECT columns INTO picked FROM audit_copy_sources WHERE source = TG_TABLE_NAME;
  INSERT INTO audit_copy_queue (source, change, record)
  VALUES (TG_TABLE_NAME, lower(TG_OP), audit_copy_pick(row_data, picked));
  RETURN NULL;
END
$$;

CREATE TRIGGER audit_copy_rows AFTER INSERT OR UPDATE OR DELETE ON listening_recovery_holder
  FOR EACH ROW EXECUTE FUNCTION audit_copy_enqueue();

CREATE TRIGGER audit_copy_truncate AFTER TRUNCATE ON listening_recovery_holder
  FOR EACH STATEMENT EXECUTE FUNCTION audit_copy_enqueue();
