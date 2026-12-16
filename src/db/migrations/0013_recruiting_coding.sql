CREATE TABLE recruiting_coding_challenges (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  brief text NOT NULL,
  starter_files jsonb NOT NULL,
  setup_command text,
  hidden_files jsonb NOT NULL DEFAULT '[]'::jsonb,
  checks jsonb NOT NULL,
  rubric text NOT NULL,
  model text NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 90 CHECK (duration_minutes > 0 AND duration_minutes <= 240),
  budget_usd numeric(6, 2) NOT NULL DEFAULT 5 CHECK (budget_usd > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE recruiting_coding_sessions (
  id uuid PRIMARY KEY,
  trial_id uuid NOT NULL REFERENCES recruiting_trials (id),
  challenge_id uuid NOT NULL REFERENCES recruiting_coding_challenges (id),
  status text NOT NULL CHECK (status IN ('starting', 'running', 'grading', 'done', 'failed')),
  task_arn text,
  sealed_task_arn text,
  agent_host text,
  gateway_key_hash text NOT NULL UNIQUE,
  budget_usd numeric(6, 2) NOT NULL CHECK (budget_usd > 0),
  spent_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (spent_usd >= 0),
  diff text,
  checks_result jsonb,
  evaluation jsonb,
  score numeric(3, 1) CHECK (score >= 0 AND score <= 10),
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz NOT NULL,
  submitted_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX recruiting_coding_sessions_open_idx ON recruiting_coding_sessions (trial_id)
  WHERE status IN ('starting', 'running', 'grading');
CREATE INDEX recruiting_coding_sessions_trial_idx ON recruiting_coding_sessions (trial_id, started_at);
CREATE INDEX recruiting_coding_sessions_active_idx ON recruiting_coding_sessions (deadline_at)
  WHERE status IN ('starting', 'running', 'grading');

CREATE TABLE recruiting_coding_ai_calls (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES recruiting_coding_sessions (id),
  model text NOT NULL,
  prompt text,
  response text,
  tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_usd numeric(10, 4) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  status integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recruiting_coding_ai_calls_session_idx ON recruiting_coding_ai_calls (session_id, created_at);
