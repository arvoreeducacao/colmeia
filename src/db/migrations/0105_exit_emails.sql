WITH emails (beside, place, step) AS (
  VALUES
    ('inform', 0.5, '{"detail":"Prazo da rescisão, exame e equipamentos","until":true,"owner":"agent","action":"draft_email","prepares":"O e-mail com os próximos passos, para o endereço pessoal, depois da conversa","approval":"people_team","collects":[],"meetings":[],"key":"severance_email","name":"E-mail da rescisão","day":-3}'::jsonb),
    ('end', -0.5, '{"detail":"Plano de saúde, FGTS e holerites","until":false,"owner":"agent","action":"draft_email","prepares":"O e-mail com as dúvidas comuns, para o endereço pessoal, na manhã do último dia","approval":"people_team","collects":[],"meetings":[],"key":"questions_email","name":"E-mail de dúvidas comuns","day":0}'::jsonb)
),
texts (place, document) AS (
  VALUES
    (1, '{"title":"E-mail da rescisão","body":"Oi, {nome}! Este e-mail reúne os próximos passos da sua saída da {empresa}. O seu último dia é {ultimo_dia}.\n\nRescisão\nO pagamento sai até {prazo_rescisao}. [cole aqui como os documentos da rescisão chegam para assinar]\n\nExame demissional\n[cole aqui a clínica, o endereço e o horário de atendimento]\n\nComputador e acessórios\n[cole aqui como devolver os equipamentos]\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    (2, '{"title":"E-mail de dúvidas comuns","body":"Oi, {nome}! Reunimos aqui as dúvidas mais comuns de quem está saindo da {empresa}.\n\nQuando a rescisão é paga?\nAté {prazo_rescisao}.\n\nO que acontece com o plano de saúde?\n[cole aqui até quando o plano vale e como pedir para continuar]\n\nComo ficam o FGTS e o seguro-desemprego?\n[cole aqui o que vale para este tipo de saída]\n\nOnde encontro os holerites e o informe de rendimentos?\n[cole aqui o caminho]\n\nO acesso à plataforma da Árvore continua?\n[cole aqui se continua e até quando]\n\nCom quem falo depois da saída?\n[cole aqui o contato do DP]\n\nAgradecemos por tudo o que você construiu com a gente."}'::jsonb)
),
latest AS (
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
  l.definition || jsonb_build_object(
    'steps',
    (
      SELECT jsonb_agg(ordered.step ORDER BY ordered.place)
      FROM (
        SELECT s.step, s.ord::numeric AS place
        FROM jsonb_array_elements(l.definition -> 'steps') WITH ORDINALITY AS s (step, ord)
        UNION ALL
        SELECT e.step, s.ord + e.place
        FROM emails e
        JOIN jsonb_array_elements(l.definition -> 'steps') WITH ORDINALITY AS s (step, ord)
          ON s.step ->> 'key' = e.beside
      ) ordered
    ),
    'documents',
    coalesce(l.definition -> 'documents', '[]'::jsonb) || (SELECT jsonb_agg(x.document ORDER BY x.place) FROM texts x)
  ),
  now()
FROM latest l
WHERE l.published_at IS NOT NULL
  AND NOT l.definition -> 'steps' @> '[{"action": "draft_email"}]'
  AND l.definition -> 'steps' @> '[{"key": "conversation"}, {"key": "inform"}, {"key": "end"}]';
