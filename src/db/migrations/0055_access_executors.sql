ALTER TABLE access_tasks
  ADD COLUMN state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'running', 'done', 'error')),
  ADD COLUMN error text;

UPDATE access_tasks SET state = 'done' WHERE status = 'done';

ALTER TABLE access_grants ADD COLUMN account_ref text;

CREATE TABLE access_revocation_approvals (
  person_id uuid PRIMARY KEY REFERENCES people (id),
  approved_by uuid NOT NULL REFERENCES people (id),
  approved_at timestamptz NOT NULL
);
