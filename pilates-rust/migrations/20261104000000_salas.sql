-- Salas por estúdio e modo de vínculo nas atribuições.
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS salas_modo VARCHAR(20) NOT NULL DEFAULT 'livre'
  CHECK (salas_modo IN ('livre','obrigatorio'));

CREATE TABLE IF NOT EXISTS sala (
  id BIGSERIAL PRIMARY KEY,
  estudio_id BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
  nome VARCHAR(120) NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (estudio_id, nome)
);
CREATE INDEX IF NOT EXISTS idx_sala_estudio ON sala(estudio_id);

ALTER TABLE atribuicao_instrutora
  ADD COLUMN IF NOT EXISTS sala_id BIGINT REFERENCES sala(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_atribuicao_sala ON atribuicao_instrutora(sala_id);
