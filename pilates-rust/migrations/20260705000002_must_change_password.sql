-- Adiciona colunas para ativação e mudança obrigatória de senha
ALTER TABLE usuario
    ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN activation_token VARCHAR(128),
    ADD COLUMN activation_expires TIMESTAMPTZ;

CREATE INDEX idx_activation_token ON usuario (activation_token)
    WHERE activation_token IS NOT NULL;

CREATE INDEX idx_activation_expires ON usuario (activation_expires)
    WHERE activation_expires IS NOT NULL;
