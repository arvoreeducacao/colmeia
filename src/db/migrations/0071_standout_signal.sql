CREATE TABLE standout_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL,
  criteria jsonb NOT NULL,
  minimum integer NOT NULL CHECK (minimum > 0),
  version integer NOT NULL DEFAULT 1,
  changed_by uuid REFERENCES people (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE standout_readings (
  person_id uuid PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  stamp text NOT NULL,
  evidence_hash text NOT NULL,
  standing boolean NOT NULL,
  content text,
  read_at timestamptz NOT NULL DEFAULT now(),
  answer text CHECK (answer IN ('makes_sense', 'does_not_hold')),
  answered_by uuid REFERENCES people (id) ON DELETE SET NULL,
  answered_at timestamptz,
  CHECK (standing = (content IS NOT NULL))
);

CREATE INDEX standout_readings_waiting ON standout_readings (read_at) WHERE standing AND answer IS NULL;
