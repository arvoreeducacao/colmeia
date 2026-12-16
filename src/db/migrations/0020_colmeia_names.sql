UPDATE recruiting_coding_challenges
SET
  checks = replace(replace(checks::text, '.enxame-checks', '.colmeia-checks'), 'enxame-start', 'colmeia-start')::jsonb,
  hidden_files = replace(hidden_files::text, '.enxame-checks', '.colmeia-checks')::jsonb,
  setup_command = replace(replace(setup_command, '.enxame-checks', '.colmeia-checks'), 'enxame-start', 'colmeia-start'),
  updated_at = now()
WHERE checks::text LIKE '%enxame-%'
  OR hidden_files::text LIKE '%.enxame-checks%'
  OR setup_command LIKE '%enxame-%';
