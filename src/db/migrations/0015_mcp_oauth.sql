CREATE TABLE mcp_clients (
  id text PRIMARY KEY,
  name text NOT NULL,
  redirect_uris text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mcp_grants (
  token_hash text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('code', 'access', 'refresh')),
  client_id text NOT NULL REFERENCES mcp_clients (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id),
  redirect_uri text,
  code_challenge text,
  scope text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mcp_grants_person_idx ON mcp_grants (person_id);
CREATE INDEX mcp_grants_expires_idx ON mcp_grants (expires_at);
