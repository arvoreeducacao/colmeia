CREATE TABLE conversation_notes (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  held_with uuid REFERENCES people (id),
  held_on date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('conversation', 'feedback')),
  content text NOT NULL,
  written_by uuid NOT NULL REFERENCES people (id),
  written_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversation_notes_person_idx ON conversation_notes (person_id, held_on DESC);
CREATE INDEX conversation_notes_held_with_idx ON conversation_notes (held_with, held_on DESC);
