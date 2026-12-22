CREATE TABLE employer_brand_reviews (
  id uuid PRIMARY KEY,
  key text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('glassdoor')),
  kind text NOT NULL CHECK (kind IN ('employee_review', 'interview_review')),
  count integer NOT NULL CHECK (count > 0),
  rating numeric(2, 1) CHECK (rating BETWEEN 1 AND 5),
  title text,
  url text,
  received_at timestamptz NOT NULL,
  alerted_at timestamptz,
  read_at timestamptz,
  read_by uuid REFERENCES people (id)
);

CREATE INDEX employer_brand_reviews_received_idx ON employer_brand_reviews (received_at DESC);

CREATE TABLE employer_brand_mentions (
  id uuid PRIMARY KEY,
  url text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('linkedin', 'web')),
  site text NOT NULL,
  title text NOT NULL,
  excerpt text NOT NULL,
  published_on date,
  found_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  dismissed_by uuid REFERENCES people (id)
);

CREATE INDEX employer_brand_mentions_found_idx ON employer_brand_mentions (found_at DESC);

CREATE TABLE employer_brand_themes (
  id uuid PRIMARY KEY,
  tone text NOT NULL CHECK (tone IN ('praise', 'complaint')),
  title text NOT NULL,
  review_ids uuid[] NOT NULL DEFAULT '{}',
  mention_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  dismissed_by uuid REFERENCES people (id)
);

CREATE TABLE employer_brand_terms (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('search', 'ignore')),
  term text NOT NULL,
  position integer NOT NULL,
  created_by uuid REFERENCES people (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX employer_brand_terms_term_idx ON employer_brand_terms (kind, lower(term));

CREATE TABLE employer_brand_runs (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('search', 'digest')),
  status text NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  found integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX employer_brand_runs_kind_idx ON employer_brand_runs (kind, started_at DESC);
