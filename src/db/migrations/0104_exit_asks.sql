CREATE TABLE exit_reasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decided_by text NOT NULL CHECK (decided_by IN ('person', 'company')),
  name text NOT NULL,
  former_names jsonb NOT NULL DEFAULT '[]',
  archived_at timestamptz,
  updated_by uuid REFERENCES people (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX exit_reasons_name_idx ON exit_reasons (decided_by, lower(name));

INSERT INTO exit_reasons (decided_by, name) VALUES
  ('person', 'Outra oportunidade de trabalho'),
  ('person', 'Salário e benefícios'),
  ('person', 'Crescimento na carreira'),
  ('person', 'Relação com a liderança'),
  ('person', 'Carga de trabalho'),
  ('person', 'Mudança de área ou de carreira'),
  ('person', 'Estudos'),
  ('person', 'Motivos pessoais'),
  ('person', 'Outro motivo'),
  ('company', 'Desempenho'),
  ('company', 'Conduta'),
  ('company', 'Reestruturação do time'),
  ('company', 'Fim do projeto ou do contrato'),
  ('company', 'Outro motivo');

CREATE TABLE exit_asks (
  id uuid PRIMARY KEY,
  request_id uuid REFERENCES flow_requests (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  asked_by uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  last_day date,
  reason text,
  comment text,
  asked_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  reminded_on date,
  UNIQUE (request_id, asked_by)
);

CREATE INDEX exit_asks_person_idx ON exit_asks (person_id, asked_at DESC);

CREATE TABLE exit_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  own_asks boolean NOT NULL,
  updated_by uuid REFERENCES people (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE exit_contacts (
  request_id uuid PRIMARY KEY REFERENCES flow_requests (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  email text NOT NULL,
  confirmed_by uuid REFERENCES people (id) ON DELETE SET NULL,
  confirmed_at timestamptz NOT NULL
);
