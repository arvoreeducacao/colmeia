CREATE TABLE time_clock_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  starts_on date,
  contract_types text[] NOT NULL DEFAULT '{}',
  without_contract boolean NOT NULL DEFAULT false,
  weekday_minutes integer[] NOT NULL DEFAULT '{0,480,480,480,480,480,0}'
    CHECK (cardinality(weekday_minutes) = 7 AND 0 <= ALL (weekday_minutes) AND 1440 >= ALL (weekday_minutes)),
  tolerance_minutes integer NOT NULL DEFAULT 10 CHECK (tolerance_minutes BETWEEN 0 AND 60),
  minimum_break_minutes integer NOT NULL DEFAULT 60 CHECK (minimum_break_minutes BETWEEN 0 AND 240),
  overtime text NOT NULL DEFAULT 'payroll' CHECK (overtime IN ('payroll', 'hour_bank')),
  employers jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(employers) = 'array'),
  software_registration text,
  updated_by uuid REFERENCES people (id),
  updated_at timestamptz
);

CREATE TABLE time_clock_people (
  person_id uuid PRIMARY KEY REFERENCES people (id),
  punches boolean,
  weekday_minutes integer[]
    CHECK (
      weekday_minutes IS NULL
      OR (cardinality(weekday_minutes) = 7 AND 0 <= ALL (weekday_minutes) AND 1440 >= ALL (weekday_minutes))
    ),
  updated_by uuid NOT NULL REFERENCES people (id),
  updated_at timestamptz NOT NULL
);

CREATE SEQUENCE time_clock_record_numbers;

ALTER TABLE time_punches
  ADD COLUMN channel text CHECK (channel IN ('web', 'slack', 'adjustment')),
  ADD COLUMN record_number bigint UNIQUE,
  ADD CONSTRAINT time_punches_own_record CHECK ((source = 'colmeia') = (record_number IS NOT NULL AND channel IS NOT NULL));

CREATE TABLE time_clock_adjustments (
  id uuid PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES people (id),
  date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('missing_punch', 'excused_day')),
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  key_id text NOT NULL,
  sealed_details bytea NOT NULL,
  requested_at timestamptz NOT NULL,
  decided_by uuid REFERENCES people (id),
  decided_at timestamptz,
  punch_id uuid REFERENCES time_punches (id),
  CHECK ((status IN ('approved', 'declined')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (punch_id IS NULL OR (kind = 'missing_punch' AND status = 'approved'))
);

CREATE INDEX time_clock_adjustments_person_idx ON time_clock_adjustments (person_id, date);
CREATE INDEX time_clock_adjustments_pending_idx ON time_clock_adjustments (requested_at) WHERE status = 'pending';

CREATE TABLE time_clock_closings (
  month text PRIMARY KEY CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL CHECK (status IN ('closed', 'reopened')),
  closed_by uuid NOT NULL REFERENCES people (id),
  closed_at timestamptz NOT NULL,
  reopened_by uuid REFERENCES people (id),
  reopened_at timestamptz,
  CHECK ((status = 'reopened') = (reopened_by IS NOT NULL AND reopened_at IS NOT NULL))
);
