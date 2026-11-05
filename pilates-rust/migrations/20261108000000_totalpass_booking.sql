-- TotalPass: configuração de place/webhook, planos, eventos, ocorrências,
-- reservas e check-ins. O financeiro de check-in fica separado de `pagamento`.

ALTER TABLE totalpass_credential
    ADD COLUMN IF NOT EXISTS place_code TEXT,
    ADD COLUMN IF NOT EXISTS webhook_token TEXT,
    ADD COLUMN IF NOT EXISTS webhook_url TEXT,
    ADD COLUMN IF NOT EXISTS webhook_registered_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS booking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS auto_confirm_checkin BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_totalpass_webhook_token
    ON totalpass_credential (webhook_token)
    WHERE webhook_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS totalpass_plan (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    plan_id INTEGER NOT NULL,
    plan_code TEXT NOT NULL DEFAULT '',
    nome TEXT NOT NULL DEFAULT '',
    valor_repasse NUMERIC(10,2) NOT NULL DEFAULT 0,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estudio_id, plan_id)
);
CREATE INDEX IF NOT EXISTS idx_totalpass_plan_estudio
    ON totalpass_plan (estudio_id);

CREATE TABLE IF NOT EXISTS totalpass_event (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    atribuicao_id BIGINT NOT NULL REFERENCES atribuicao_instrutora(id) ON DELETE CASCADE,
    event_id BIGINT NOT NULL,
    plan_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'pt-BR',
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estudio_id, atribuicao_id)
);
CREATE INDEX IF NOT EXISTS idx_totalpass_event_estudio
    ON totalpass_event (estudio_id);

CREATE TABLE IF NOT EXISTS totalpass_occurrence (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    totalpass_event_id BIGINT NOT NULL REFERENCES totalpass_event(id) ON DELETE CASCADE,
    occurrence_uuid TEXT NOT NULL UNIQUE,
    data DATE NOT NULL,
    slots_total INTEGER NOT NULL DEFAULT 0,
    slots_in_use INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    sincronizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (totalpass_event_id, data)
);
CREATE INDEX IF NOT EXISTS idx_totalpass_occurrence_data
    ON totalpass_occurrence (estudio_id, data);

CREATE TABLE IF NOT EXISTS totalpass_booking (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    occurrence_id BIGINT NOT NULL REFERENCES totalpass_occurrence(id) ON DELETE CASCADE,
    slot_id TEXT NOT NULL UNIQUE,
    user_external_code TEXT,
    user_nome TEXT,
    user_email TEXT,
    user_documento TEXT,
    user_telefone TEXT,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','confirmed','denied','cancelled','expired')),
    booked_at TIMESTAMPTZ,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_totalpass_booking_occurrence
    ON totalpass_booking (occurrence_id, status);

CREATE TABLE IF NOT EXISTS totalpass_checkin (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    external_key TEXT NOT NULL,
    place_code TEXT NOT NULL,
    plan_code TEXT NOT NULL DEFAULT '',
    user_external_code TEXT,
    user_nome TEXT,
    user_email TEXT,
    user_documento TEXT,
    user_telefone TEXT,
    started_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'recebido'
        CHECK (status IN ('recebido','validado','confirmado','recusado','expirado','duplicado','plano_nao_mapeado','erro')),
    aluno_id BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
    booking_id BIGINT REFERENCES totalpass_booking(id) ON DELETE SET NULL,
    valor_repasse NUMERIC(10,2) NOT NULL DEFAULT 0,
    repasse_status TEXT NOT NULL DEFAULT 'a_receber'
        CHECK (repasse_status IN ('a_receber','faturado','recebido','divergente')),
    erro_validacao TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estudio_id, external_key)
);
CREATE INDEX IF NOT EXISTS idx_totalpass_checkin_data
    ON totalpass_checkin (estudio_id, started_at);
CREATE INDEX IF NOT EXISTS idx_totalpass_checkin_status
    ON totalpass_checkin (estudio_id, status);
