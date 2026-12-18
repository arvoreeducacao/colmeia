CREATE TABLE gupy_jobs (
  id bigint PRIMARY KEY,
  code text,
  name text NOT NULL,
  status text,
  type text,
  num_vacancies integer,
  department_name text,
  role_name text,
  branch_name text,
  publication_type text,
  created_at timestamptz,
  updated_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gupy_applications (
  id bigint PRIMARY KEY,
  gupy_job_id bigint NOT NULL REFERENCES gupy_jobs (id),
  candidate_gupy_id bigint,
  candidate_name text,
  candidate_email text,
  current_step text,
  status text,
  score numeric,
  created_at timestamptz,
  updated_at timestamptz,
  ended_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gupy_applications_job_idx ON gupy_applications (gupy_job_id);
CREATE INDEX gupy_applications_candidate_idx ON gupy_applications (candidate_gupy_id);

CREATE TABLE gupy_imports (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
  started_by uuid REFERENCES people (id),
  jobs integer NOT NULL DEFAULT 0,
  applications integer NOT NULL DEFAULT 0,
  failed_jobs integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX gupy_imports_started_idx ON gupy_imports (started_at DESC);
