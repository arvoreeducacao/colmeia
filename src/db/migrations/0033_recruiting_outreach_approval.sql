ALTER TABLE recruiting_openings ADD COLUMN outreach_approval boolean NOT NULL DEFAULT true;
ALTER TABLE recruiting_openings ALTER COLUMN outreach_approval SET DEFAULT false;
