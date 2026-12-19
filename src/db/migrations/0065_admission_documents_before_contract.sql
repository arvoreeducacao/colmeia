UPDATE flow_template_versions v
SET definition = jsonb_set(
  v.definition,
  '{steps}',
  (
    SELECT jsonb_agg(e.step ORDER BY CASE WHEN e.step ->> 'key' = 'documents' THEN c.ord - 0.5 ELSE e.ord END)
    FROM jsonb_array_elements(v.definition -> 'steps') WITH ORDINALITY AS e (step, ord)
    CROSS JOIN (
      SELECT x.ord
      FROM jsonb_array_elements(v.definition -> 'steps') WITH ORDINALITY AS x (step, ord)
      WHERE x.step ->> 'key' = 'contract'
    ) c
  )
)
FROM flow_templates t
WHERE t.id = v.template_id
  AND t.kind = 'admission'
  AND (
    SELECT x.ord FROM jsonb_array_elements(v.definition -> 'steps') WITH ORDINALITY AS x (step, ord)
    WHERE x.step ->> 'key' = 'documents'
  ) > (
    SELECT x.ord FROM jsonb_array_elements(v.definition -> 'steps') WITH ORDINALITY AS x (step, ord)
    WHERE x.step ->> 'key' = 'contract'
  );

UPDATE flow_steps s
SET position = -s.position - 1
FROM flow_steps d
JOIN flow_steps c ON c.request_id = d.request_id AND c.key = 'contract'
JOIN flow_requests r ON r.id = d.request_id AND r.kind = 'admission'
WHERE d.key = 'documents'
  AND d.position > c.position
  AND s.request_id = d.request_id
  AND s.position BETWEEN c.position AND d.position;

UPDATE flow_steps s
SET position = CASE WHEN s.key = 'documents' THEN m.first ELSE -s.position END
FROM (SELECT request_id, min(-position - 1) AS first FROM flow_steps WHERE position < 0 GROUP BY request_id) m
WHERE s.request_id = m.request_id
  AND s.position < 0;
