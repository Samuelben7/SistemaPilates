-- Credenciais TotalPass por estúdio (tenant).
-- Guardadas criptografadas com a mesma chave de criptografia de credenciais
-- já usada pelo Asaas (ASAAS_ENCRYPTION_KEY).
CREATE TABLE IF NOT EXISTS totalpass_credential (
    id BIGSERIAL PRIMARY KEY,
    estudio_id BIGINT NOT NULL UNIQUE REFERENCES estudio(id) ON DELETE CASCADE,
    ambiente VARCHAR(20) NOT NULL DEFAULT 'production'
        CHECK (ambiente IN ('staging', 'production')),
    place_api_key_criptografada TEXT NOT NULL,
    place_api_key_nonce_b64 TEXT NOT NULL,
    partner_api_key_criptografada TEXT NOT NULL,
    partner_api_key_nonce_b64 TEXT NOT NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    cadastrado_por_id BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_totalpass_credential_estudio
    ON totalpass_credential (estudio_id);
