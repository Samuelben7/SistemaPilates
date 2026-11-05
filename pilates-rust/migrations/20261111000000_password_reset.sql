ALTER TABLE usuario
    ADD COLUMN IF NOT EXISTS password_reset_token TEXT,
    ADD COLUMN IF NOT EXISTS password_reset_expires TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_usuario_password_reset_token
    ON usuario (password_reset_token)
    WHERE password_reset_token IS NOT NULL;
