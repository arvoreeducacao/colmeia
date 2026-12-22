ALTER TABLE learning_lesson_completions
  ADD COLUMN first_try smallint CHECK (first_try >= 0);
