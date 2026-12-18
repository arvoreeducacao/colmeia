ALTER TABLE time_off_requests
  ADD COLUMN sent_to_payroll_at timestamptz,
  ADD COLUMN sent_to_payroll_by uuid REFERENCES people (id);

CREATE INDEX time_off_requests_unsent_idx ON time_off_requests (start_date)
  WHERE status = 'approved' AND sent_to_payroll_at IS NULL;
