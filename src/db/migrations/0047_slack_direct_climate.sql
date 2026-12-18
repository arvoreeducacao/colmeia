CREATE TABLE slack_direct_climate (
  day date NOT NULL,
  group_key text NOT NULL,
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  sentiment numeric(3, 2) NOT NULL CHECK (sentiment BETWEEN 1 AND 5),
  themes text[] NOT NULL DEFAULT '{}',
  authors integer NOT NULL CHECK (authors >= 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, group_key)
);
