CREATE TABLE quick_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place text NOT NULL CHECK (place IN ('benefits', 'journey')),
  title text NOT NULL,
  note text NOT NULL DEFAULT '',
  url text NOT NULL,
  contracts text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES people (id) ON DELETE SET NULL
);
