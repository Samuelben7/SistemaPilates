-- Estende PostgreSQL (CITEXT — case-insensitive email)
CREATE EXTENSION IF NOT EXISTS citext;

-- ============================================================
-- USUARIO (sem FK para estudio por enquanto — adicionado na m2)
-- ============================================================
CREATE TABLE usuario (
    id                BIGSERIAL PRIMARY KEY,
    password          VARCHAR(128) NOT NULL,
    last_login        TIMESTAMPTZ,
    is_superuser      BOOLEAN NOT NULL DEFAULT FALSE,
    first_name        VARCHAR(150) NOT NULL DEFAULT '',
    last_name         VARCHAR(150) NOT NULL DEFAULT '',
    is_staff          BOOLEAN NOT NULL DEFAULT FALSE,
    is_active         BOOLEAN NOT NULL DEFAULT FALSE,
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
    foto_perfil       VARCHAR(255),
    estudio_id        BIGINT
);
CREATE INDEX idx_usuario_tipo ON usuario(tipo);
CREATE INDEX idx_usuario_estudio ON usuario(estudio_id);
CREATE INDEX idx_usuario_nascimento ON usuario(
    EXTRACT(MONTH FROM data_nascimento),
    EXTRACT(DAY FROM data_nascimento)
) WHERE data_nascimento IS NOT NULL;
