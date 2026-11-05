-- =====================================================
-- Evolução do Aluno (prontuário fisioterapêutico)
-- =====================================================
-- Cada registro é uma sessão. Imutável; pode ser deletado.
-- Mapa corporal em JSONB: 8 partes × 3 flags (alongamento, fortalecimento,
-- mobilidade). Estrutura: { "quadril": {"along": true, "fort": false, "mob": true}, ... }
-- =====================================================

CREATE TABLE evolucao (
    id                BIGSERIAL PRIMARY KEY,
    aluno_id          BIGINT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    estudio_id        BIGINT NOT NULL REFERENCES estudio(id) ON DELETE CASCADE,
    registrado_por_id BIGINT NOT NULL REFERENCES usuario(id) ON DELETE RESTRICT,
    data_sessao       DATE NOT NULL DEFAULT CURRENT_DATE,
    criado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Dor chegada
    dor_chegada_tem       BOOLEAN NOT NULL,
    dor_chegada_escala    SMALLINT CHECK (dor_chegada_escala BETWEEN 1 AND 10),
    -- Dor saída
    dor_saida_tem         BOOLEAN NOT NULL,
    dor_saida_escala      SMALLINT CHECK (dor_saida_escala BETWEEN 1 AND 10),

    -- Power House (abdômen/core): ótimo | bom | ruim
    power_house          VARCHAR(10) CHECK (power_house IN ('otimo', 'bom', 'ruim')),

    -- Observações/intercorrências (texto livre)
    observacoes         TEXT,

    -- Mapa corporal (JSONB): {parte: {along, fort, mob}}
    mapa_corporal       JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Constraint: data_sessao não pode ser futura
    CONSTRAINT ck_evolucao_data_sessao CHECK (data_sessao <= CURRENT_DATE),

    -- Constraint: se dor_chegada_tem=false, escala deve ser NULL
    CONSTRAINT ck_dor_chegada_escala CHECK (
        (dor_chegada_tem = TRUE AND dor_chegada_escala IS NOT NULL)
        OR (dor_chegada_tem = FALSE AND dor_chegada_escala IS NULL)
    ),

    CONSTRAINT ck_dor_saida_escala CHECK (
        (dor_saida_tem = TRUE AND dor_saida_escala IS NOT NULL)
        OR (dor_saida_tem = FALSE AND dor_saida_escala IS NULL)
    )
);

-- Índices para consultas comuns
CREATE INDEX idx_evolucao_aluno_data ON evolucao(aluno_id, data_sessao DESC);
CREATE INDEX idx_evolucao_estudio ON evolucao(estudio_id);
CREATE INDEX idx_evolucao_data ON evolucao(data_sessao DESC);
CREATE INDEX idx_evolucao_registrado_por ON evolucao(registrado_por_id);
