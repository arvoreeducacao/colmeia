CREATE TABLE past_review_cycles (
  id integer PRIMARY KEY,
  name text NOT NULL,
  starts_on date,
  ends_on date,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE past_reviews (
  id integer PRIMARY KEY,
  cycle_id integer NOT NULL REFERENCES past_review_cycles (id) ON DELETE CASCADE,
  person_id uuid REFERENCES people (id) ON DELETE CASCADE,
  person_source_id integer NOT NULL,
  person_name text NOT NULL,
  released boolean NOT NULL,
  content text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX past_reviews_person_idx ON past_reviews (person_id);
CREATE INDEX past_reviews_cycle_idx ON past_reviews (cycle_id);

CREATE TABLE past_feedbacks (
  id integer PRIMARY KEY,
  giver_id uuid REFERENCES people (id) ON DELETE CASCADE,
  giver_name text NOT NULL,
  receiver_id uuid REFERENCES people (id) ON DELETE CASCADE,
  receiver_source_id integer NOT NULL,
  receiver_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('positive', 'constructive', 'other')),
  anonymous boolean NOT NULL,
  given_on date NOT NULL,
  content text,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX past_feedbacks_giver_idx ON past_feedbacks (giver_id);
CREATE INDEX past_feedbacks_receiver_idx ON past_feedbacks (receiver_id);

CREATE TABLE past_surveys (
  id integer PRIMARY KEY,
  name text NOT NULL,
  starts_on date,
  ends_on date,
  answered integer NOT NULL CHECK (answered >= 5),
  content text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);
