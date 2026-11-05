-- =============================================================================
-- Saas: admin da plataforma + planos de assinatura + receitas/despesas
-- do app (não do estúdio) + pagamento manual de matrícula (controle).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Libera 'admin' como tipo válido do usuário.
-- -----------------------------------------------------------------------------
ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_tipo_check;
ALTER TABLE usuario
  ADD CONSTRAINT usuario_tipo_check
  CHECK (tipo IN ('estudio', 'instrutora', 'aluno', 'admin'));

-- -----------------------------------------------------------------------------
-- 2. Planos de assinatura DO APP (vendidos pelo admin aos estúdios).
-- Distintos dos `plano` de Pilates (que pertence ao estúdio).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS saas_plan (
  id              BIGSERIAL PRIMARY KEY,
  nome            VARCHAR(80) NOT NULL,
  descricao       TEXT,
  valor_mensal    NUMERIC(10,2) NOT NULL,
  limite_alunos   INTEGER,        -- NULL = ilimitado
  limite_estudios INTEGER,        -- sempre 1 no MVP; NULL = "white label" (sem limite)
  ativo           BOOLEAN NOT NULL DEFAULT TRUE,
  asaas_product_id TEXT,          -- preenchido depois que o produto é cadastrado no Asaas
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 3. Assinatura do estúdio. 1:1 com estudio (um estúdio tem no máximo uma
-- assinatura ativa).  Histórico: cancela e cria outra se mudar de plano.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription (
  id                       BIGSERIAL PRIMARY KEY,
  estudio_id               BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
  plan_id                  BIGINT NOT NULL REFERENCES saas_plan(id),
  status                   VARCHAR(20) NOT NULL DEFAULT 'pendente'
                            CHECK (status IN ('pendente', 'ativa', 'atrasada', 'cancelada', 'trial')),
  valor_mensal             NUMERIC(10,2) NOT NULL,
  data_inicio              DATE NOT NULL,
  proxima_cobranca         DATE,
  data_cancelamento        DATE,
  asaas_subscription_id    TEXT,    -- ID da assinatura no Asaas
  asaas_customer_id        TEXT,    -- ID do cliente no Asaas
  criado_em                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS subscription_estudio_idx ON subscription(estudio_id);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_ativa_uniq
  ON subscription(estudio_id) WHERE status IN ('pendente', 'ativa', 'atrasada', 'trial');

-- -----------------------------------------------------------------------------
-- 4. Receitas do SaaS (assinaturas que o admin recebe dos estúdios).
-- Lançado a cada pagamento confirmado (via webhook Asaas ou manual).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS saas_revenue (
  id                    BIGSERIAL PRIMARY KEY,
  subscription_id       BIGINT REFERENCES subscription(id) ON DELETE SET NULL,
  estudio_id            BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
  valor                 NUMERIC(10,2) NOT NULL,
  data_pagamento        DATE NOT NULL,
  competencia           DATE NOT NULL,         -- mês que essa receita cobre
  metodo                VARCHAR(20) NOT NULL DEFAULT 'asaas'
                          CHECK (metodo IN ('asaas', 'pix', 'transferencia', 'dinheiro', 'manual')),
  asaas_payment_id      TEXT,
  observacoes           TEXT,
  criado_em             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS saas_revenue_estudio_idx ON saas_revenue(estudio_id);
CREATE INDEX IF NOT EXISTS saas_revenue_data_idx ON saas_revenue(data_pagamento DESC);

-- -----------------------------------------------------------------------------
-- 5. Despesas do admin (taxa Asaas, infra, etc).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS saas_expense (
  id              BIGSERIAL PRIMARY KEY,
  categoria       VARCHAR(40) NOT NULL
                    CHECK (categoria IN ('asaas_fee', 'infra', 'marketing', 'impostos', 'outros')),
  descricao       TEXT NOT NULL,
  valor           NUMERIC(10,2) NOT NULL,
  data_pagamento  DATE NOT NULL,
  observacoes     TEXT,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS saas_expense_data_idx ON saas_expense(data_pagamento DESC);

-- -----------------------------------------------------------------------------
-- 6. Pagamento MANUAL de matrícula (controle da empresa, sem Asaas).
-- Marca matrícula como paga em dinheiro/PIX, só pra gestão.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS manual_payment (
  id                  BIGSERIAL PRIMARY KEY,
  matricula_plano_id  BIGINT NOT NULL REFERENCES matricula_plano(id) ON DELETE CASCADE,
  valor               NUMERIC(10,2) NOT NULL,
  data_pagamento      DATE NOT NULL,
  metodo              VARCHAR(20) NOT NULL DEFAULT 'dinheiro'
                        CHECK (metodo IN ('dinheiro', 'pix', 'transferencia', 'cartao', 'outros')),
  observacoes         TEXT,
  registrado_por_id   BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS manual_payment_matricula_idx ON manual_payment(matricula_plano_id);

-- -----------------------------------------------------------------------------
-- 7. Despesas DA EMPRESA (estúdio): limpeza, manutenção, etc.
-- Diferente do `saas_expense` que é do ADMIN.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS estudio_expense (
  id              BIGSERIAL PRIMARY KEY,
  estudio_id      BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
  categoria       VARCHAR(40) NOT NULL
                    CHECK (categoria IN ('limpeza', 'manutencao', 'aluguel', 'marketing', 'outros')),
  descricao       TEXT NOT NULL,
  valor           NUMERIC(10,2) NOT NULL,
  data_pagamento  DATE NOT NULL,
  observacoes     TEXT,
  registrado_por_id BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS estudio_expense_estudio_idx ON estudio_expense(estudio_id);
CREATE INDEX IF NOT EXISTS estudio_expense_data_idx ON estudio_expense(data_pagamento DESC);

-- -----------------------------------------------------------------------------
-- 8. Cria o usuário ADMIN da plataforma (você).
-- Senha: a mesma convenção dos outros resets (Mova@2026) — TROQUE no 1º login.
-- -----------------------------------------------------------------------------
-- Será inserido via psql no deploy, gerando o hash argon2 via script Python
-- (ver instruções em scripts/create_admin.py).
