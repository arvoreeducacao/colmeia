WITH emails (contract, follows, place, step) AS (
  VALUES
    ('clt', 'record', 0.1, '{"detail":"Contratação, valor, início, benefícios e o formulário de boas-vindas","until":true,"owner":"agent","prepares":"O e-mail da proposta, para o DP aprovar; o valor sai do cadastro só na hora do envio","approval":"payroll","collects":[],"meetings":[],"key":"proposal_email","name":"E-mail da proposta","day":-30,"action":"draft_email"}'::jsonb),
    ('clt', 'medical_exam', 0.2, '{"detail":null,"until":true,"owner":"agent","prepares":"O e-mail com a clínica da empresa da pessoa, para o DP aprovar","approval":"payroll","collects":[],"meetings":[],"key":"medical_exam_email","name":"E-mail do exame admissional","day":-7,"action":"draft_email"}'::jsonb),
    ('clt', 'medical_exam', 0.3, '{"detail":null,"until":true,"owner":"agent","prepares":"O e-mail com o CNPJ da empresa e o link de documentos para o comprovante","approval":"payroll","collects":[],"meetings":[],"key":"bank_account_email","name":"E-mail da conta no Itaú","day":-7,"action":"draft_email"}'::jsonb),
    ('clt', 'equipment', 0.4, '{"detail":"Quem envia completa o rastreio e a data; nenhuma senha vai no texto","until":true,"owner":"agent","prepares":"O e-mail do envio, para completar com o rastreio e a data","approval":"people_team","collects":[],"meetings":[],"key":"equipment_email","name":"E-mail do envio do computador","day":-5,"action":"draft_email"}'::jsonb),
    ('clt', 'access', 0.5, '{"detail":"Com a agenda do primeiro dia, tirada dos convites já criados","until":false,"owner":"agent","prepares":"O e-mail com a data, a agenda do primeiro dia e o pedido da foto","approval":"people_team","collects":[],"meetings":[],"key":"first_day_email","name":"Como será o primeiro dia","day":-2,"action":"draft_email"}'::jsonb),
    ('clt', 'access', 0.6, '{"detail":"O primeiro acesso é pelo \"Esqueceu a senha?\" do Google, com o código no e-mail pessoal","until":false,"owner":"agent","prepares":"O e-mail com a conta, o link do Slack, a verificação em duas etapas e o horário do primeiro dia","approval":"people_team","collects":[],"meetings":[],"key":"work_email_email","name":"E-mail do acesso à conta da Árvore","day":-1,"action":"draft_email"}'::jsonb),
    ('pj', 'record', 0.1, '{"detail":"Contratação, valor, início, benefícios e o formulário de boas-vindas","until":true,"owner":"agent","prepares":"O e-mail da proposta, para o DP aprovar; o valor sai do cadastro só na hora do envio","approval":"payroll","collects":[],"meetings":[],"key":"proposal_email","name":"E-mail da proposta","day":-30,"action":"draft_email"}'::jsonb),
    ('pj', 'equipment', 0.2, '{"detail":"Quem envia completa o rastreio e a data; nenhuma senha vai no texto","until":true,"owner":"agent","prepares":"O e-mail do envio, para completar com o rastreio e a data","approval":"people_team","collects":[],"meetings":[],"key":"equipment_email","name":"E-mail do envio do computador","day":-5,"action":"draft_email"}'::jsonb),
    ('pj', 'access', 0.3, '{"detail":"Com a agenda do primeiro dia, tirada dos convites já criados","until":false,"owner":"agent","prepares":"O e-mail com a data, a agenda do primeiro dia e o pedido da foto","approval":"people_team","collects":[],"meetings":[],"key":"first_day_email","name":"Como será o primeiro dia","day":-2,"action":"draft_email"}'::jsonb),
    ('pj', 'access', 0.4, '{"detail":"O primeiro acesso é pelo \"Esqueceu a senha?\" do Google, com o código no e-mail pessoal","until":false,"owner":"agent","prepares":"O e-mail com a conta, o link do Slack, a verificação em duas etapas e o horário do primeiro dia","approval":"people_team","collects":[],"meetings":[],"key":"work_email_email","name":"E-mail do acesso à conta da Árvore","day":-1,"action":"draft_email"}'::jsonb)
),
texts (contract, place, document) AS (
  VALUES
    ('clt', 1, '{"title":"E-mail da proposta","body":"Oi, {nome}! Que bom que você topou vir para a {empresa}. Seguem os detalhes da proposta que combinamos na conversa:\n\nContratação: CLT\nSalário: {remuneracao}\nInício: {data_inicio}\n\nOs benefícios de quem é CLT estão aqui: [cole aqui o link dos benefícios CLT].\n\nPara a gente preparar a sua chegada, preencha o formulário de boas-vindas em até 3 dias: [cole aqui o link do formulário de boas-vindas].\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    ('clt', 2, '{"title":"E-mail do exame admissional (Leitura)","body":"Oi, {nome}! O próximo passo da sua admissão é o exame admissional. Você pode ir sem agendar:\n\n[cole aqui a clínica, o endereço e o horário de atendimento]\n\nLeve um documento com foto. A clínica manda o resultado para dp@arvore.com.br e rh@superautor.com.br, e você não precisa mandar nada.\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    ('clt', 3, '{"title":"E-mail do exame admissional (Escrita)","body":"Oi, {nome}! O próximo passo da sua admissão é o exame admissional. Você pode ir sem agendar:\n\nNITMED\nAv. Feliciano Sodré, 47, Centro, Niterói\nAtendimento das 7h às 11h\n\nLeve um documento com foto. A clínica manda o resultado direto para o nosso DP, e você não precisa mandar nada.\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    ('clt', 4, '{"title":"E-mail da conta no Itaú","body":"Oi, {nome}! O seu salário é pago numa conta do Itaú no seu nome.\n\nSe o banco pedir os dados da empresa na abertura, a {empresa} tem o CNPJ {cnpj}.\n\nCom a conta aberta, mande o comprovante com banco, agência e conta pelo link de documentos da admissão, o mesmo em que você mandou os outros documentos.\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    ('clt', 5, '{"title":"E-mail do envio do computador","body":"Oi, {nome}! O seu computador já está a caminho do endereço que você informou no cadastro.\n\nCódigo de rastreio: [cole aqui o código de rastreio]\nPrevisão de chegada: [cole aqui a data prevista]\n\nA senha do computador chega em separado, pelo time de TI."}'::jsonb),
    ('clt', 6, '{"title":"Como será o primeiro dia","body":"Oi, {nome}! Falta pouco para você chegar. O seu primeiro dia é {dia_inicio}, e a agenda está assim:\n\n{agenda_primeiro_dia}\n\nO convite de cada conversa chega na sua agenda do Google.\n\nResponda este e-mail com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.\n\nSe quiser incluir dependentes no plano de saúde, conte também quantos são. O DP pede os dados depois.\n\nQualquer dúvida, é só responder este e-mail. Até lá!"}'::jsonb),
    ('clt', 7, '{"title":"E-mail do acesso à conta da Árvore","body":"Oi, {nome}! A sua conta da {empresa} é {email_trabalho}. Para o primeiro acesso, entre no Google com esse e-mail, clique em \"Esqueceu a senha?\" e use o código que chega neste seu e-mail pessoal para criar a sua senha.\n\nNo primeiro acesso, ative a verificação em duas etapas do Google em até 3 dias: [cole aqui o link do guia da verificação em duas etapas].\n\nDepois de entrar no Google, crie a sua conta no Slack com o mesmo e-mail por este link: {slack_cadastro}\n\nNo seu primeiro dia, {data_inicio}, a gente começa às 9h com a conversa do time de Gente. O convite já está na sua agenda."}'::jsonb),
    ('pj', 1, '{"title":"E-mail da proposta","body":"Oi, {nome}! Que bom que você topou vir para a {empresa}. Seguem os detalhes da proposta que combinamos na conversa:\n\nContratação: PJ\nValor mensal: {remuneracao}\nInício: {data_inicio}\n\nA ajuda de custo de quem é PJ está explicada aqui: [cole aqui o link da ajuda de custo PJ].\n\nPara a gente preparar a sua chegada, preencha o formulário de boas-vindas em até 3 dias: [cole aqui o link do formulário de boas-vindas].\n\nQualquer dúvida, é só responder este e-mail."}'::jsonb),
    ('pj', 2, '{"title":"E-mail do envio do computador","body":"Oi, {nome}! O seu computador já está a caminho do endereço que você informou no cadastro.\n\nCódigo de rastreio: [cole aqui o código de rastreio]\nPrevisão de chegada: [cole aqui a data prevista]\n\nA senha do computador chega em separado, pelo time de TI."}'::jsonb),
    ('pj', 3, '{"title":"Como será o primeiro dia","body":"Oi, {nome}! Falta pouco para você chegar. O seu primeiro dia é {dia_inicio}, e a agenda está assim:\n\n{agenda_primeiro_dia}\n\nO convite de cada conversa chega na sua agenda do Google.\n\nResponda este e-mail com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.\n\nQualquer dúvida, é só responder este e-mail. Até lá!"}'::jsonb),
    ('pj', 4, '{"title":"E-mail do acesso à conta da Árvore","body":"Oi, {nome}! A sua conta da {empresa} é {email_trabalho}. Para o primeiro acesso, entre no Google com esse e-mail, clique em \"Esqueceu a senha?\" e use o código que chega neste seu e-mail pessoal para criar a sua senha.\n\nNo primeiro acesso, ative a verificação em duas etapas do Google em até 3 dias: [cole aqui o link do guia da verificação em duas etapas].\n\nDepois de entrar no Google, crie a sua conta no Slack com o mesmo e-mail por este link: {slack_cadastro}\n\nNo seu primeiro dia, {data_inicio}, a gente começa às 9h com a conversa do time de Gente. O convite já está na sua agenda."}'::jsonb)
),
latest AS (
  SELECT DISTINCT ON (v.template_id)
    v.template_id,
    v.version,
    v.definition,
    v.published_at,
    CASE WHEN v.definition -> 'steps' @> '[{"key": "medical_exam"}]' THEN 'clt' ELSE 'pj' END AS contract
  FROM flow_template_versions v
  JOIN flow_templates t ON t.id = v.template_id
  WHERE t.kind = 'admission' AND t.archived_at IS NULL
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
        WHERE s.step ->> 'key' <> 'welcome'
        UNION ALL
        SELECT e.step, s.ord + e.place
        FROM emails e
        JOIN jsonb_array_elements(l.definition -> 'steps') WITH ORDINALITY AS s (step, ord)
          ON s.step ->> 'key' = e.follows
        WHERE e.contract = l.contract
      ) ordered
    ),
    'documents',
    (l.definition -> 'documents') || (
      SELECT jsonb_agg(x.document ORDER BY x.place) FROM texts x WHERE x.contract = l.contract
    )
  ),
  now()
FROM latest l
WHERE l.published_at IS NOT NULL
  AND NOT l.definition -> 'steps' @> '[{"action": "draft_email"}]'
  AND l.definition -> 'steps' @> '[{"key": "record"}, {"key": "access"}, {"key": "equipment"}]';
