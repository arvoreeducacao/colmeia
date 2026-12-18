CREATE TABLE slack_connections (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  slack_user_id text NOT NULL,
  slack_team_id text NOT NULL,
  scopes text NOT NULL,
  token_cipher text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK ((revoked_at IS NULL) = (token_cipher IS NOT NULL))
);

CREATE UNIQUE INDEX slack_connections_one_active ON slack_connections (person_id) WHERE revoked_at IS NULL;
