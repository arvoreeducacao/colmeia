CREATE TABLE conversation_rubric_versions (
  version integer PRIMARY KEY CHECK (version > 0),
  definition jsonb NOT NULL,
  source text NOT NULL CHECK (source IN ('starter', 'agent', 'person')),
  saved_by uuid REFERENCES people (id),
  saved_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES people (id),
  published_at timestamptz,
  effective_from date
);

CREATE TABLE conversations (
  id uuid PRIMARY KEY,
  source text NOT NULL,
  external_id text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('meeting', 'chat')),
  kind text NOT NULL CHECK (kind IN ('one_on_one', 'results_meeting', 'other')),
  leader_id uuid REFERENCES people (id),
  person_id uuid REFERENCES people (id),
  participant_ids uuid[] NOT NULL,
  held_at timestamptz NOT NULL,
  minutes integer CHECK (minutes >= 0),
  link text,
  rubric_version integer REFERENCES conversation_rubric_versions (version),
  signals text,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE INDEX conversations_held_idx ON conversations (held_at DESC);
CREATE INDEX conversations_leader_idx ON conversations (leader_id, held_at DESC);
CREATE INDEX conversations_participants_idx ON conversations USING gin (participant_ids);

CREATE TABLE conversation_feedbacks (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  position integer NOT NULL,
  giver_id uuid NOT NULL REFERENCES people (id),
  receiver_id uuid NOT NULL REFERENCES people (id),
  given_at timestamptz NOT NULL,
  content text NOT NULL,
  UNIQUE (conversation_id, position)
);

CREATE INDEX conversation_feedbacks_giver_idx ON conversation_feedbacks (giver_id, given_at DESC);
CREATE INDEX conversation_feedbacks_receiver_idx ON conversation_feedbacks (receiver_id, given_at DESC);

CREATE TABLE conversation_alerts (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('conduct')),
  at_second integer NOT NULL DEFAULT 0 CHECK (at_second >= 0),
  raised_at timestamptz NOT NULL DEFAULT now(),
  seen_by uuid REFERENCES people (id),
  seen_at timestamptz,
  UNIQUE (conversation_id, kind, at_second)
);
