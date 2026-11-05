-- Substituição de aulas entre instrutoras.
-- Um pedido/atribuição para cobrir as aulas de uma instrutora num dia específico.
-- Fluxo: instrutora pede (aberta p/ todas ou pendente p/ uma) ou a dona atribui
-- direto (aceita). Ao aceitar, as aulas daquele dia, quando dadas, são creditadas
-- à substituta (o valor segue quem deu a aula).

CREATE TABLE IF NOT EXISTS substituicao (
    id                        BIGSERIAL PRIMARY KEY,
    estudio_id                BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    instrutora_origem_id      BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    instrutora_substituta_id  BIGINT REFERENCES usuario(id) ON DELETE SET NULL, -- NULL = aberta
    data                      DATE NOT NULL,
    status                    VARCHAR(16) NOT NULL DEFAULT 'aberta',
    criado_por_id             BIGINT NOT NULL REFERENCES usuario(id),
    observacao                TEXT,
    criado_em                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    respondido_em             TIMESTAMPTZ,
    CHECK (status IN ('aberta','pendente','aceita','recusada','cancelada'))
);
CREATE INDEX IF NOT EXISTS idx_sub_estudio    ON substituicao(estudio_id);
CREATE INDEX IF NOT EXISTS idx_sub_origem     ON substituicao(instrutora_origem_id);
CREATE INDEX IF NOT EXISTS idx_sub_substituta ON substituicao(instrutora_substituta_id);
CREATE INDEX IF NOT EXISTS idx_sub_data       ON substituicao(data);

-- Marca na aula quem foi substituído — razão do valor ir p/ outra instrutora.
ALTER TABLE aula_ministrada
    ADD COLUMN IF NOT EXISTS substituicao_de_instrutora_id BIGINT REFERENCES usuario(id);

-- Substituição por horário específico (NULL = dia todo). Permite cobrir só uma aula
-- (ex.: a instrutora vai chegar atrasada num horário e pede substituição só nele).
ALTER TABLE substituicao ADD COLUMN IF NOT EXISTS horario_inicio TIME;
ALTER TABLE substituicao ADD COLUMN IF NOT EXISTS horario_fim TIME;
