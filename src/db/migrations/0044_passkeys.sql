ALTER TABLE sessions ADD COLUMN passkey_verified_at timestamptz;

CREATE TABLE passkey_credentials (
  credential_id text PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX passkey_credentials_person_idx ON passkey_credentials (person_id);

CREATE TABLE passkey_challenges (
  token_hash text NOT NULL REFERENCES sessions (token_hash) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (token_hash, purpose)
);
