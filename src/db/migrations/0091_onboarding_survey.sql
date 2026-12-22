CREATE TABLE learning_survey_answers (
  person_id uuid NOT NULL REFERENCES people (id),
  track_id text NOT NULL,
  lesson_id text NOT NULL,
  answers text NOT NULL,
  answered_at timestamptz NOT NULL,
  PRIMARY KEY (person_id, track_id, lesson_id)
);

CREATE INDEX learning_survey_answers_lesson_idx ON learning_survey_answers (track_id, lesson_id);

CREATE TABLE learning_survey_themes (
  id uuid NOT NULL,
  track_id text NOT NULL,
  lesson_id text NOT NULL,
  answer_count integer NOT NULL,
  themes text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (track_id, lesson_id)
);

CREATE TABLE learning_reminders (
  person_id uuid NOT NULL REFERENCES people (id),
  track_id text NOT NULL,
  lesson_id text NOT NULL,
  sent_by uuid REFERENCES people (id),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, track_id, lesson_id, sent_at)
);

CREATE TABLE probation_questions (
  id uuid PRIMARY KEY,
  respondent text NOT NULL CHECK (respondent IN ('person', 'leader')),
  position integer NOT NULL,
  text text NOT NULL,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (respondent, position)
);
