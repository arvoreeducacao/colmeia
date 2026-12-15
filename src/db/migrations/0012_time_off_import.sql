CREATE TABLE time_off_people (
  person_id uuid PRIMARY KEY REFERENCES people (id),
  employer text,
  contract_type text,
  active boolean NOT NULL,
  key_id text,
  sealed_payroll_code bytea,
  CHECK ((key_id IS NULL) = (sealed_payroll_code IS NULL))
);

CREATE TABLE time_off_accrual_periods (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  entitled_days numeric(6, 2) NOT NULL CHECK (entitled_days >= 0),
  payroll_taken_days numeric(6, 2) NOT NULL CHECK (payroll_taken_days >= 0),
  concession_deadline date,
  origin text NOT NULL CHECK (origin IN ('payroll', 'calculated')),
  base_date date,
  CHECK (start_date <= end_date)
);

CREATE INDEX time_off_accrual_periods_person_idx ON time_off_accrual_periods (person_id, start_date);

ALTER TABLE time_off_requests
  ADD COLUMN accrual_period_id uuid REFERENCES time_off_accrual_periods (id),
  ADD COLUMN leader_id uuid REFERENCES people (id),
  ADD COLUMN sent_to_accountant boolean NOT NULL DEFAULT false,
  ADD COLUMN sent_to_accountant_at timestamptz,
  ADD COLUMN notes_key_id text,
  ADD COLUMN sealed_notes bytea,
  ADD COLUMN pay_key_id text,
  ADD COLUMN sealed_pay bytea,
  ADD CONSTRAINT time_off_requests_notes_sealed CHECK ((notes_key_id IS NULL) = (sealed_notes IS NULL)),
  ADD CONSTRAINT time_off_requests_pay_sealed CHECK ((pay_key_id IS NULL) = (sealed_pay IS NULL));

CREATE TABLE time_off_holidays (
  date date PRIMARY KEY,
  name text
);

CREATE TABLE time_off_settings (
  name text PRIMARY KEY CHECK (name IN ('payroll_admins', 'default_approver', 'minimum_notice_days')),
  value jsonb NOT NULL
);

CREATE TABLE time_off_import_rows (
  source text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('person', 'accrual_period', 'request', 'holiday', 'setting')),
  record_id text NOT NULL,
  fingerprint text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, kind, record_id)
);
