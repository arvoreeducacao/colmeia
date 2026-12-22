CREATE TABLE recruiting_call_plans (
  opening_id uuid PRIMARY KEY REFERENCES recruiting_openings (id),
  scenario_ids jsonb NOT NULL CHECK (jsonb_typeof(scenario_ids) = 'array'),
  exercise_id uuid REFERENCES recruiting_call_exercises (id),
  pitch text,
  invite_days integer NOT NULL DEFAULT 7 CHECK (invite_days BETWEEN 1 AND 30),
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
