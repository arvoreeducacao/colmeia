ALTER TABLE recruiting_openings ADD COLUMN feedback_channel text NOT NULL DEFAULT 'email'
  CHECK (feedback_channel IN ('email', 'whatsapp_and_email', 'whatsapp_or_email'));
