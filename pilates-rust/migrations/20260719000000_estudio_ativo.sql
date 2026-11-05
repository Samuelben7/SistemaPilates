-- Ativar/desativar estúdio (admin pode suspender por inadimplência).
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS ativo BOOLEAN NOT NULL DEFAULT TRUE;

-- Default true pros estúdios existentes.
UPDATE estudio SET ativo = TRUE WHERE ativo IS NULL;
