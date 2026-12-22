ALTER TABLE recruiting_trial_exercise_tests ADD COLUMN cases_done integer NOT NULL DEFAULT 0 CHECK (cases_done >= 0);
