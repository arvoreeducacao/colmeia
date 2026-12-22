CREATE TABLE exit_talks (
  request_id uuid PRIMARY KEY REFERENCES flow_requests (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  happened_on date NOT NULL,
  held_by uuid REFERENCES people (id) ON DELETE SET NULL,
  reason text,
  notes text NOT NULL,
  leaders_read_reason boolean NOT NULL DEFAULT false,
  recorded_by uuid REFERENCES people (id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL
);

ALTER TABLE exit_settings ADD COLUMN leaders_read_reason boolean NOT NULL DEFAULT false;

WITH latest AS (
  SELECT DISTINCT ON (v.template_id) v.template_id, v.version, v.definition, v.published_at
  FROM flow_template_versions v
  JOIN flow_templates t ON t.id = v.template_id
  WHERE t.kind = 'offboarding' AND t.archived_at IS NULL
  ORDER BY v.template_id, v.version DESC
)
INSERT INTO flow_template_versions (template_id, version, definition, published_at)
SELECT
  l.template_id,
  l.version + 1,
  jsonb_set(
    l.definition,
    '{steps}',
    (
      SELECT jsonb_agg(ordered.step ORDER BY ordered.place)
      FROM (
        SELECT s.step, s.ord::numeric AS place
        FROM jsonb_array_elements(l.definition -> 'steps') WITH ORDINALITY AS s (step, ord)
        UNION ALL
        SELECT '{"detail":"Só quando a pessoa pediu para sair","until":true,"owner":"people_team","action":"record_exit_talk","prepares":null,"approval":null,"collects":[],"meetings":[],"key":"exit_talk","name":"Registro da conversa de saída","day":-1}'::jsonb, s.ord + 0.5
        FROM jsonb_array_elements(l.definition -> 'steps') WITH ORDINALITY AS s (step, ord)
        WHERE s.step ->> 'key' = 'exit_interview'
      ) ordered
    )
  ),
  now()
FROM latest l
WHERE l.published_at IS NOT NULL
  AND NOT l.definition -> 'steps' @> '[{"action": "record_exit_talk"}]'
  AND l.definition -> 'steps' @> '[{"key": "exit"}, {"key": "exit_interview"}]';
