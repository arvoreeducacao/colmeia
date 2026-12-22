ALTER TABLE positions
  ADD COLUMN merged_into uuid REFERENCES positions (id),
  ADD COLUMN merged_seniority_id uuid REFERENCES seniorities (id);

CREATE TABLE position_merges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  position_id uuid NOT NULL REFERENCES positions (id),
  changes jsonb NOT NULL,
  merged_by uuid REFERENCES people (id) ON DELETE SET NULL,
  merged_at timestamptz NOT NULL DEFAULT now(),
  undone_by uuid REFERENCES people (id) ON DELETE SET NULL,
  undone_at timestamptz
);

CREATE INDEX position_merges_position_idx ON position_merges (position_id, merged_at DESC);

CREATE TABLE position_merge_people (
  merge_id uuid NOT NULL REFERENCES position_merges (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  from_position_id uuid NOT NULL REFERENCES positions (id),
  from_seniority_id uuid REFERENCES seniorities (id),
  to_seniority_id uuid REFERENCES seniorities (id),
  PRIMARY KEY (merge_id, person_id)
);

CREATE TABLE access_own_packages (
  person_id uuid PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES positions (id),
  items jsonb NOT NULL
);
