CREATE TABLE conduct_findings (
  id uuid PRIMARY KEY,
  dedupe_key text NOT NULL UNIQUE,
  case_id uuid NOT NULL REFERENCES compliance_cases (id) ON DELETE CASCADE,
  speaker_person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('meeting', 'direct')),
  held_at timestamptz NOT NULL,
  at_second integer,
  link text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conduct_findings_speaker_idx ON conduct_findings (speaker_person_id, held_at DESC);

CREATE TABLE listening_report_people (
  report_id uuid NOT NULL REFERENCES listening_reports (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  added_by uuid REFERENCES people (id) ON DELETE SET NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id, person_id)
);

DROP TABLE conversation_alerts;
