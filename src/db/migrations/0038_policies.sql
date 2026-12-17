CREATE TABLE policies (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE policy_versions (
  policy_id uuid NOT NULL REFERENCES policies (id),
  version integer NOT NULL,
  title text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('everyone', 'leaders')),
  body text NOT NULL,
  ai_sections text[] NOT NULL DEFAULT '{}',
  saved_by uuid REFERENCES people (id),
  saved_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES people (id),
  published_at timestamptz,
  PRIMARY KEY (policy_id, version)
);

CREATE TABLE policy_questions (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  channel text NOT NULL CHECK (channel IN ('slack', 'web')),
  question text NOT NULL,
  topic text NOT NULL,
  answered boolean NOT NULL,
  asked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX policy_questions_asked_idx ON policy_questions (asked_at);

CREATE TABLE policy_topics (
  topic text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('drafted', 'dismissed')),
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE policy_notices (
  id uuid PRIMARY KEY,
  policy_id uuid NOT NULL REFERENCES policies (id),
  version integer NOT NULL,
  title text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('everyone', 'leaders')),
  message text NOT NULL,
  edited boolean NOT NULL DEFAULT false,
  recipients integer NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('proposed', 'sent', 'dismissed')),
  sent integer NOT NULL DEFAULT 0,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (policy_id, version)
);
