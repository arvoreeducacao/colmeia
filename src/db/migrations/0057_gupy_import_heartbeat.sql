ALTER TABLE gupy_imports ADD COLUMN heartbeat_at timestamptz NOT NULL DEFAULT now();
