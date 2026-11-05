-- =====================================================
-- Pendência de Evolução
-- Quando uma aula é marcada como "finalizada" ou "nao_compareceu",
-- a matricula_plano do aluno fica flagged como `precisa_evolucao = TRUE`.
-- Quando uma evolução é registrada para essa aula (vinculada por data_sessao),
-- o flag é resetado para FALSE.
-- =====================================================

ALTER TABLE matricula_plano
    ADD COLUMN precisa_evolucao BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_matplano_pendente
    ON matricula_plano (plano_id)
    WHERE precisa_evolucao = TRUE;

COMMENT ON COLUMN matricula_plano.precisa_evolucao IS
  'TRUE quando o aluno teve aula e ainda não tem evolução registrada para essa sessão.';
