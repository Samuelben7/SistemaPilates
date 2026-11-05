-- Periodicidade da assinatura (mensal, trimestral, semestral, anual).
-- 'valor_mensal' passa a significar "valor pelo período" (ex: anual = 10× o mensal).
ALTER TABLE subscription
  ADD COLUMN IF NOT EXISTS periodicidade VARCHAR(15) NOT NULL DEFAULT 'mensal'
    CHECK (periodicidade IN ('mensal', 'trimestral', 'semestral', 'anual'));

-- Default pros registros existentes.
UPDATE subscription SET periodicidade = 'mensal' WHERE periodicidade IS NULL;
