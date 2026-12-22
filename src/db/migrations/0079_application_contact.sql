ALTER TABLE recruiting_applications
  ADD COLUMN contact_name text,
  ADD COLUMN contact_phone text,
  ADD COLUMN contact_phone_index text,
  ADD COLUMN offered_name text,
  ADD COLUMN offered_phone text,
  ADD COLUMN offered_phone_index text,
  ADD COLUMN offered_at timestamptz;

CREATE INDEX recruiting_applications_contact_phone_index_idx ON recruiting_applications (contact_phone_index)
  WHERE contact_phone_index IS NOT NULL;
