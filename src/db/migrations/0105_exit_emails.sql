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

WITH changes (step_key, patch) AS (
  VALUES
    ('exit', '{"detail":"Aviso conforme o contrato de prestação de serviços"}'::jsonb),
    ('payroll_conversation', '{"detail":"Documentos, último pagamento e devolução do equipamento"}'::jsonb),
    ('severance_email', '{"detail":"Encerramento do contrato, última nota fiscal e equipamentos","name":"E-mail de próximos passos"}'::jsonb),
    ('documents', '{"detail":"Encerramento do contrato assinado e última nota fiscal","name":"Documentos do encerramento"}'::jsonb),
    ('questions_email', '{"detail":"Último pagamento, benefícios e contato"}'::jsonb)
),
texts (place, document) AS (
  VALUES
    (1, '{"title":"E-mail de próximos passos","body":"Oi, {nome}! Este e-mail reúne os próximos passos do encerramento do seu contrato com a {empresa}. O seu último dia é {ultimo_dia}.\n\nEncerramento do contrato\n[cole aqui como o documento chega para assinar]\n\nÚltima nota fiscal\n[cole aqui até quando emitir a nota e quando o pagamento sai]\n\nComputador e acessórios\n[cole aqui como devolver os equipamentos]\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    (2, '{"title":"E-mail de dúvidas comuns","body":"Oi, {nome}! Reunimos aqui as dúvidas mais comuns de quem está encerrando o contrato com a {empresa}.\n\nQuando sai o último pagamento?\n[cole aqui a data e o que a última nota inclui]\n\nO que acontece com os benefícios?\n[cole aqui quais terminam e em que dia, ou apague este trecho]\n\nO acesso à plataforma da Árvore continua?\n[cole aqui se continua e até quando]\n\nCom quem falo depois da saída?\n[cole aqui o contato]\n\nAgradecemos por tudo o que você construiu com a gente."}'::jsonb)
),
latest AS (
  SELECT DISTINCT ON (v.template_id) v.template_id, t.created_at, v.definition, v.published_at
  FROM flow_template_versions v
  JOIN flow_templates t ON t.id = v.template_id
  WHERE t.kind = 'offboarding' AND t.archived_at IS NULL
  ORDER BY v.template_id, v.version DESC
),
source AS (
  SELECT l.definition
  FROM latest l
  WHERE l.published_at IS NOT NULL
    AND l.definition -> 'steps' @> '[{"key": "conversation"}, {"key": "severance_email", "action": "draft_email"}, {"key": "questions_email", "action": "draft_email"}]'
    AND NOT EXISTS (
      SELECT 1 FROM latest o WHERE o.definition ->> 'contract' = 'pj'
    )
    AND NOT EXISTS (
      SELECT 1 FROM flow_templates t
      WHERE t.kind = 'offboarding' AND t.archived_at IS NULL AND lower(t.name) = 'desligamento pj'
    )
  ORDER BY l.created_at, l.template_id
  LIMIT 1
),
created AS (
  INSERT INTO flow_templates (id, kind, name)
  SELECT gen_random_uuid(), 'offboarding', 'Desligamento PJ' FROM source
  RETURNING id
)
INSERT INTO flow_template_versions (template_id, version, definition, published_at)
SELECT
  c.id,
  1,
  s.definition || jsonb_build_object(
    'contract',
    'pj',
    'steps',
    (
      SELECT jsonb_agg(x.step || coalesce(p.patch, '{}'::jsonb) ORDER BY x.ord)
      FROM jsonb_array_elements(s.definition -> 'steps') WITH ORDINALITY AS x (step, ord)
      LEFT JOIN changes p ON p.step_key = x.step ->> 'key'
      WHERE x.step ->> 'action' IS DISTINCT FROM 'prepare_severance'
    ),
    'documents',
    coalesce(
      (
        SELECT jsonb_agg(d.document ORDER BY d.ord)
        FROM jsonb_array_elements(s.definition -> 'documents') WITH ORDINALITY AS d (document, ord)
        WHERE d.document ->> 'title' !~ '^E-mail (da rescisão|de dúvidas comuns)( \(|$)'
      ),
      '[]'::jsonb
    ) || (SELECT jsonb_agg(t.document ORDER BY t.place) FROM texts t)
  ),
  now()
FROM created c
CROSS JOIN source s;
