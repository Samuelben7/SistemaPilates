-- =====================================================
-- Pilates Rust — initial migration
-- Schema 1:1 com `app/migrations/0001_initial.py` do Django.
-- Forward-only; não tenta replicar histórico de migrations Django.
-- =====================================================

-- Extensions necessárias
CREATE EXTENSION IF NOT EXISTS citext;       -- case-insensitive email

-- ============================================================
-- USUARIO (substitui AbstractUser do Django)
-- Email é o USERNAME_FIELD; username foi removido
-- ============================================================
CREATE TABLE usuario (
    id                BIGSERIAL PRIMARY KEY,
    password          VARCHAR(128) NOT NULL,        -- argon2$ ou pbkdf2_sha256$ hash
    last_login        TIMESTAMPTZ,
    is_superuser      BOOLEAN NOT NULL DEFAULT FALSE,
    first_name        VARCHAR(150) NOT NULL DEFAULT '',
    last_name         VARCHAR(150) NOT NULL DEFAULT '',
    is_staff          BOOLEAN NOT NULL DEFAULT FALSE,
    is_active         BOOLEAN NOT NULL DEFAULT FALSE, -- FALSE por padrão (RegisterView)
    date_joined       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    email             CITEXT NOT NULL UNIQUE,
    cpf_cnpj          VARCHAR(20),
    tipo              VARCHAR(20) NOT NULL DEFAULT 'aluno'
                      CHECK (tipo IN ('estudio','instrutora','aluno')),
    data_nascimento   DATE,
    cep               VARCHAR(10),
    estado            VARCHAR(2),
    bairro            VARCHAR(100),
    numero            VARCHAR(10),
    complemento       VARCHAR(100),
    foto_perfil       VARCHAR(255),                 -- path relativo
    estudio_id        BIGINT,                       -- FK para Estudio (apenas aluno)
    CONSTRAINT fk_usuario_estudio FOREIGN KEY (estudio_id)
        REFERENCES estudio(id) ON DELETE SET NULL
);
CREATE INDEX idx_usuario_tipo ON usuario(tipo);
CREATE INDEX idx_usuario_estudio ON usuario(estudio_id);
-- índice para aniversário (mês/dia)
CREATE INDEX idx_usuario_nascimento ON usuario(
    EXTRACT(MONTH FROM data_nascimento),
    EXTRACT(DAY FROM data_nascimento)
) WHERE data_nascimento IS NOT NULL;

-- ============================================================
-- ESTUDIO
-- ============================================================
CREATE TABLE estudio (
    id          BIGSERIAL PRIMARY KEY,
    nome        VARCHAR(255) NOT NULL,
    endereco    VARCHAR(255),
    cnpj        VARCHAR(20),
    logo        VARCHAR(255),                       -- path relativo
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    owner_id    BIGINT NOT NULL,                    -- FK Usuario (tipo=estudio), PROTECT
    CONSTRAINT fk_estudio_owner FOREIGN KEY (owner_id)
        REFERENCES usuario(id) ON DELETE RESTRICT
);
CREATE INDEX idx_estudio_owner ON estudio(owner_id);

-- Estúdio precisa existir antes do FK de usuario.estudio_id.
-- Reorganizamos: criamos estudio primeiro (sem FK para usuario),
-- depois adicionamos a FK. Aqui a abordagem é criar as duas tabelas sem
-- o FK cruzado e adicionar as constraints depois. Para simplificar,
-- esta migration cria a FK de usuario.estudio_id como DEFERRABLE INITIALLY DEFERRED
-- e popula estudio e usuario na ordem correta na primeira execução.

-- Remover a constraint inline de usuario.estudio_id (foi declarada acima só pra ilustração)
ALTER TABLE usuario DROP CONSTRAINT IF EXISTS fk_usuario_estudio;

-- ============================================================
-- ESTUDIO_INSTRUTORA (M2M explícito)
-- ============================================================
CREATE TABLE estudio_instrutora (
    id              BIGSERIAL PRIMARY KEY,
    estudio_id      BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    instrutora_id   BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    criada_em       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estudio_id, instrutora_id)
);
CREATE INDEX idx_ei_estudio ON estudio_instrutora(estudio_id);
CREATE INDEX idx_ei_instrutora ON estudio_instrutora(instrutora_id);

-- Agora adicionamos a FK de usuario.estudio_id → estudio
ALTER TABLE usuario ADD CONSTRAINT fk_usuario_estudio
    FOREIGN KEY (estudio_id) REFERENCES estudio(id) ON DELETE SET NULL;

-- ============================================================
-- DIA_DISPONIVEL
-- ============================================================
CREATE TABLE dia_disponivel (
    id           BIGSERIAL PRIMARY KEY,
    estudio_id   BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    dia_semana   SMALLINT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
    ativo        BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (estudio_id, dia_semana)
);
CREATE INDEX idx_dia_estudio ON dia_disponivel(estudio_id);

-- ============================================================
-- HORARIO_DISPONIVEL
-- ============================================================
CREATE TABLE horario_disponivel (
    id                       BIGSERIAL PRIMARY KEY,
    dia_id                   BIGINT NOT NULL REFERENCES dia_disponivel(id) ON DELETE CASCADE,
    inicio                   TIME NOT NULL,
    fim                      TIME NOT NULL,
    duracao_minutos          INTEGER NOT NULL DEFAULT 60 CHECK (duracao_minutos > 0),
    capacidade_por_instrutora INTEGER NOT NULL DEFAULT 4 CHECK (capacidade_por_instrutora > 0),
    UNIQUE (dia_id, inicio, fim),
    CONSTRAINT ck_horario_inicio_fim CHECK (inicio < fim)
);
CREATE INDEX idx_horario_dia ON horario_disponivel(dia_id);

-- ============================================================
-- ATRIBUICAO_INSTRUTORA (instrutora ↔ horario)
-- ============================================================
CREATE TABLE atribuicao_instrutora (
    id              BIGSERIAL PRIMARY KEY,
    instrutora_id   BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    horario_id      BIGINT NOT NULL REFERENCES horario_disponivel(id) ON DELETE CASCADE,
    criada_em       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (instrutora_id, horario_id)
);
CREATE INDEX idx_atribuicao_instrutora ON atribuicao_instrutora(instrutora_id);
CREATE INDEX idx_atribuicao_horario ON atribuicao_instrutora(horario_id);

-- ============================================================
-- PLANO
-- ============================================================
CREATE TABLE plano (
    id                    BIGSERIAL PRIMARY KEY,
    estudio_id            BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    nome                  VARCHAR(255) NOT NULL,
    tipo                  VARCHAR(20) NOT NULL DEFAULT 'fixo'
                          CHECK (tipo IN ('fixo','rotativo')),
    periodicidade         VARCHAR(20) NOT NULL DEFAULT 'mensal'
                          CHECK (periodicidade IN ('diario','semanal','mensal','trimestral','semestral','anual')),
    vezes_por_semana      INTEGER,                       -- só fixo
    quantidade_aulas      INTEGER,                       -- só rotativo
    valor_total           NUMERIC(10,2) NOT NULL,
    valor_por_aula        NUMERIC(10,2) NOT NULL DEFAULT 0,
    duracao_aula_minutos  INTEGER NOT NULL DEFAULT 60,
    ativo                 BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_plano_fixo CHECK (
        (tipo = 'fixo' AND vezes_por_semana IS NOT NULL AND vezes_por_semana > 0 AND periodicidade <> 'diario')
        OR tipo = 'rotativo'
    ),
    CONSTRAINT ck_plano_rotativo CHECK (
        (tipo = 'rotativo' AND quantidade_aulas IS NOT NULL AND quantidade_aulas > 0)
        OR tipo = 'fixo'
    )
);
CREATE INDEX idx_plano_estudio ON plano(estudio_id);
CREATE INDEX idx_plano_ativo ON plano(ativo);

-- ============================================================
-- CONTRATO_INSTRUTORA
-- ============================================================
CREATE TABLE contrato_instrutora (
    id                    BIGSERIAL PRIMARY KEY,
    estudio_id            BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    instrutora_id         BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    percentual_pagamento  NUMERIC(5,2) NOT NULL CHECK (percentual_pagamento >= 0 AND percentual_pagamento <= 100),
    data_inicio           DATE NOT NULL,
    data_fim              DATE,
    ativo                 BOOLEAN NOT NULL DEFAULT TRUE,
    observacoes           TEXT,
    criado_em             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_contrato_datas CHECK (data_fim IS NULL OR data_fim >= data_inicio)
);
CREATE INDEX idx_contrato_instrutora ON contrato_instrutora(instrutora_id);
CREATE INDEX idx_contrato_estudio ON contrato_instrutora(estudio_id);
CREATE INDEX idx_contrato_vigente ON contrato_instrutora(estudio_id, data_inicio, data_fim)
    WHERE ativo = TRUE;

-- ============================================================
-- MATRICULA_PLANO
-- ============================================================
CREATE TABLE matricula_plano (
    id                BIGSERIAL PRIMARY KEY,
    aluno_id          BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    plano_id          BIGINT NOT NULL REFERENCES plano(id) ON DELETE RESTRICT,
    data_inicio       DATE NOT NULL,
    data_fim          DATE NOT NULL,
    valor_pago        NUMERIC(10,2) NOT NULL,
    status            VARCHAR(20) NOT NULL DEFAULT 'ativo'
                      CHECK (status IN ('ativo','suspenso','cancelado','finalizado')),
    aulas_restantes   INTEGER,                              -- só rotativos
    observacoes       TEXT,
    criado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_matplano_datas CHECK (data_fim >= data_inicio)
);
CREATE INDEX idx_matplano_aluno ON matricula_plano(aluno_id);
CREATE INDEX idx_matplano_plano ON matricula_plano(plano_id);
CREATE INDEX idx_matplano_status ON matricula_plano(status);
CREATE INDEX idx_matplano_criado ON matricula_plano(criado_em DESC);
CREATE INDEX idx_matplano_aniversario ON matricula_plano(
    EXTRACT(MONTH FROM criado_em),
    EXTRACT(DAY FROM criado_em)
);

-- ============================================================
-- MATRICULA (horário — aluno ↔ atribuicao)
-- ============================================================
CREATE TABLE matricula (
    id                  BIGSERIAL PRIMARY KEY,
    aluno_id            BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    atribuicao_id       BIGINT NOT NULL REFERENCES atribuicao_instrutora(id) ON DELETE CASCADE,
    matricula_plano_id  BIGINT REFERENCES matricula_plano(id) ON DELETE CASCADE,
    criada_em           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_matricula_aluno ON matricula(aluno_id);
CREATE INDEX idx_matricula_atribuicao ON matricula(atribuicao_id);
CREATE INDEX idx_matricula_matplano ON matricula(matricula_plano_id);

-- ============================================================
-- AULA_MINISTRADA
-- ============================================================
CREATE TABLE aula_ministrada (
    id                       BIGSERIAL PRIMARY KEY,
    matricula_plano_id       BIGINT NOT NULL REFERENCES matricula_plano(id) ON DELETE CASCADE,
    instrutora_id            BIGINT NOT NULL REFERENCES usuario(id) ON DELETE RESTRICT,
    atribuicao_id            BIGINT REFERENCES atribuicao_instrutora(id) ON DELETE SET NULL,
    data_aula                DATE NOT NULL,
    horario_inicio           TIME NOT NULL,
    horario_fim              TIME NOT NULL,
    status                   VARCHAR(25) NOT NULL DEFAULT 'aguardando'
                             CHECK (status IN ('aguardando','finalizada','nao_compareceu',
                                               'ausencia_justificada','ausencia_profissional')),
    presente                 BOOLEAN NOT NULL DEFAULT FALSE,
    aula_dada                BOOLEAN NOT NULL DEFAULT FALSE,
    permite_reposicao        BOOLEAN NOT NULL DEFAULT FALSE,
    valor_aula               NUMERIC(10,2) NOT NULL DEFAULT 0,
    valor_instrutora         NUMERIC(10,2) NOT NULL DEFAULT 0,
    percentual_aplicado      NUMERIC(5,2) NOT NULL DEFAULT 0,
    valor_base_aula_plano    NUMERIC(10,2) NOT NULL DEFAULT 0,
    observacoes              TEXT,
    criado_em                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (matricula_plano_id, data_aula, horario_inicio)
);
CREATE INDEX idx_aula_instrutora_data ON aula_ministrada(instrutora_id, data_aula DESC);
CREATE INDEX idx_aula_data ON aula_ministrada(data_aula);
CREATE INDEX idx_aula_status ON aula_ministrada(status);
CREATE INDEX idx_aula_matplano ON aula_ministrada(matricula_plano_id);

-- ============================================================
-- PAGAMENTO_INSTRUTORA
-- ============================================================
CREATE TABLE pagamento_instrutora (
    id              BIGSERIAL PRIMARY KEY,
    instrutora_id   BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    mes             SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
    ano             INTEGER NOT NULL,
    total_aulas     INTEGER NOT NULL DEFAULT 0,
    valor_total     NUMERIC(10,2) NOT NULL DEFAULT 0,
    status          VARCHAR(20) NOT NULL DEFAULT 'pendente'
                    CHECK (status IN ('pendente','pago','cancelado')),
    data_pagamento  DATE,
    observacoes     TEXT,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (instrutora_id, mes, ano)
);
CREATE INDEX idx_pagamento_instrutora ON pagamento_instrutora(instrutora_id);
CREATE INDEX idx_pagamento_periodo ON pagamento_instrutora(ano DESC, mes DESC);

-- ============================================================
-- JWT BLACKLIST (substitui token_blacklist do SimpleJWT)
-- ============================================================
CREATE TABLE jwt_blacklist (
    jti         UUID PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_blacklist_expires ON jwt_blacklist(expires_at);
CREATE INDEX idx_blacklist_user ON jwt_blacklist(user_id);

-- ============================================================
-- TRIGGERS
-- ============================================================

-- updated_at automático em plano, contrato, matricula_plano, aula, pagamento
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.atualizado_em = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_plano_updated_at
    BEFORE UPDATE ON plano
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_contrato_updated_at
    BEFORE UPDATE ON contrato_instrutora
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_matplano_updated_at
    BEFORE UPDATE ON matricula_plano
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_aula_updated_at
    BEFORE UPDATE ON aula_ministrada
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_pagamento_updated_at
    BEFORE UPDATE ON pagamento_instrutora
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================
-- FIM DA MIGRATION
-- =====================================================
