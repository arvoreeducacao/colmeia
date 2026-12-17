ALTER TABLE recruiting_interviews ADD COLUMN meeting_url text;

CREATE TABLE recruiting_interview_recordings (
  interview_id uuid PRIMARY KEY REFERENCES recruiting_interviews (id) ON DELETE CASCADE,
  bot_id text UNIQUE,
  status text NOT NULL CHECK (status IN ('waiting', 'recording', 'saving', 'done', 'failed')),
  failure text,
  attempts integer NOT NULL DEFAULT 0,
  object_key text,
  size_bytes bigint,
  chunk_bytes integer,
  file_key text,
  transcript text,
  reading text,
  duration_seconds integer,
  recorder_erased_at timestamptz,
  dispatched_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX recruiting_interview_recordings_open_idx ON recruiting_interview_recordings (status)
  WHERE status IN ('waiting', 'recording', 'saving');
