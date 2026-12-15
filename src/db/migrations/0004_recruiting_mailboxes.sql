CREATE TABLE recruiting_mailboxes (
  person_id uuid PRIMARY KEY REFERENCES people (id),
  email text NOT NULL,
  refresh_token_cipher text NOT NULL,
  scopes text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
