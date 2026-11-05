-- Dia padrão de disponibilização da folha de pagamento das instrutoras.
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS dia_pagamento SMALLINT NOT NULL DEFAULT 5
  CHECK (dia_pagamento BETWEEN 1 AND 31);
