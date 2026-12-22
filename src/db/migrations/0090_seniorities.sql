CREATE TABLE seniorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  rank integer NOT NULL,
  archived_at timestamptz,
  updated_by uuid REFERENCES people (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX seniorities_name_idx ON seniorities (lower(name));

INSERT INTO seniorities (name, rank) VALUES ('Júnior', 1), ('Pleno', 2), ('Sênior', 3);

ALTER TABLE people ADD COLUMN seniority_id uuid REFERENCES seniorities (id);

ALTER TABLE positions
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN former_names jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN updated_by uuid REFERENCES people (id) ON DELETE SET NULL,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE recruiting_openings ADD COLUMN hire_seniority_id uuid REFERENCES seniorities (id);

CREATE TABLE person_position_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  from_position_id uuid REFERENCES positions (id),
  to_position_id uuid REFERENCES positions (id),
  from_seniority_id uuid REFERENCES seniorities (id),
  to_seniority_id uuid REFERENCES seniorities (id),
  corrected_by uuid REFERENCES people (id) ON DELETE SET NULL,
  corrected_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX person_position_corrections_person_idx ON person_position_corrections (person_id, corrected_at);
