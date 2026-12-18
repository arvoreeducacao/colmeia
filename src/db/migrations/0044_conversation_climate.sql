CREATE TABLE conversation_climate (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  held_on date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('one_on_one', 'results_meeting', 'other')),
  sentiment smallint NOT NULL CHECK (sentiment BETWEEN 1 AND 5),
  themes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversation_climate_held_idx ON conversation_climate (held_on DESC);
