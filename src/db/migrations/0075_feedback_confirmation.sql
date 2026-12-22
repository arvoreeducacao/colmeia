ALTER TABLE conversation_feedbacks
  ADD COLUMN state text NOT NULL DEFAULT 'earlier'
    CHECK (state IN ('earlier', 'waiting', 'confirmed', 'refused')),
  ADD COLUMN decided_at timestamptz,
  ADD COLUMN told_at timestamptz;
CREATE INDEX conversation_feedbacks_waiting_idx ON conversation_feedbacks (giver_id) WHERE state = 'waiting';
ALTER TABLE agent_launches DROP CONSTRAINT agent_launches_key_check;
ALTER TABLE agent_launches ADD CONSTRAINT agent_launches_key_check
  CHECK (key IN ('one_on_one_nudges', 'feedback_confirmation', 'peer_feedback', 'weekly_checkin', 'climate_signals', 'slack_direct_climate'));
