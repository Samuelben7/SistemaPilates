-- Cobrança Asaas por matrícula: guarda o customer/cobrança do Asaas e se é recorrente.
-- Geralmente 1 cobrança por matrícula; plano mensal pode ser recorrente (assinatura).
ALTER TABLE matricula_plano
  ADD COLUMN IF NOT EXISTS asaas_customer_id VARCHAR(64),
  ADD COLUMN IF NOT EXISTS asaas_cobranca_id VARCHAR(64),   -- payment id OU subscription id
  ADD COLUMN IF NOT EXISTS asaas_invoice_url TEXT,          -- link pra compartilhar c/ o aluno
  ADD COLUMN IF NOT EXISTS asaas_recorrente BOOLEAN NOT NULL DEFAULT false;
