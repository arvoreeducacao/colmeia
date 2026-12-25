CREATE TABLE office_room_holds (
  event_id text PRIMARY KEY,
  room_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  CHECK (ends_at >= starts_at)
);

CREATE INDEX office_room_holds_ends_at_idx ON office_room_holds (ends_at);
