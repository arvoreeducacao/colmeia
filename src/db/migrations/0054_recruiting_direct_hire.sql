ALTER TABLE recruiting_openings ADD COLUMN hire_contract text
  CHECK (hire_contract IS NULL OR hire_contract IN ('clt', 'pj', 'internship', 'temporary'));
