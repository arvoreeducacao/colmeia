ALTER TABLE time_off_requests
  ADD COLUMN sold_days smallint CHECK (sold_days BETWEEN 0 AND 30);
