CREATE TABLE climate_slack_channels (
  channel_id text PRIMARY KEY,
  name text NOT NULL,
  added_by uuid REFERENCES people (id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz
);

CREATE TABLE slack_climate (
  week date NOT NULL,
  group_key text NOT NULL,
  team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
  sentiment numeric(3, 2) NOT NULL CHECK (sentiment BETWEEN 1 AND 5),
  themes text[] NOT NULL DEFAULT '{}',
  authors integer NOT NULL CHECK (authors >= 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week, group_key)
);
