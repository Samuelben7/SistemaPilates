-- Tokens de push notification (Expo/FCM) por usuário.
CREATE TABLE IF NOT EXISTS push_token (
    id             BIGSERIAL PRIMARY KEY,
    usuario_id     BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    token          TEXT NOT NULL UNIQUE,
    platform       TEXT,
    criado_em      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_token_usuario ON push_token(usuario_id);
