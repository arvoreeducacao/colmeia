ALTER TABLE recruiting_openings
  ADD COLUMN hire_contract text
    CHECK (hire_contract IS NULL OR hire_contract IN ('clt', 'pj', 'internship', 'temporary')),
  ADD COLUMN hire_position_id uuid REFERENCES positions (id),
  ADD COLUMN hire_start_date date;
