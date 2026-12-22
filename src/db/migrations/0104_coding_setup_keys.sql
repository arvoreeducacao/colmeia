ALTER TABLE recruiting_coding_setups ADD COLUMN has_keys boolean NOT NULL DEFAULT false;

CREATE INDEX recruiting_coding_setups_keys_idx ON recruiting_coding_setups (trial_id) WHERE has_keys;
