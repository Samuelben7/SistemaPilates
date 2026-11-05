-- Comissão da instrutora sobre o repasse TotalPass (separada do percentual
-- normal de aula) + vínculo do check-in com a instrutora.
ALTER TABLE contrato_instrutora
    ADD COLUMN IF NOT EXISTS percentual_totalpass NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (percentual_totalpass >= 0 AND percentual_totalpass <= 100);

ALTER TABLE totalpass_checkin
    ADD COLUMN IF NOT EXISTS instrutora_id BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS percentual_instrutora NUMERIC(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS valor_instrutora NUMERIC(10,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_totalpass_checkin_instrutora
    ON totalpass_checkin (instrutora_id, started_at);
