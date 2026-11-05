-- Modo de cobrança dos alunos: manual (dono controla) ou Asaas.
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS billing_mode VARCHAR(10) NOT NULL DEFAULT 'manual'
  CHECK (billing_mode IN ('manual', 'asaas'));
