-- RBAC / permissões configuráveis por estúdio
--
-- 1) Permissão por instrutora: a dona libera (ou não) cada instrutora a fazer matrículas.
-- 2) Regras configuráveis do estúdio: teto de reposições/mês e antecedência mínima.

ALTER TABLE estudio_instrutora
    ADD COLUMN IF NOT EXISTS pode_matricular BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE estudio
    ADD COLUMN IF NOT EXISTS max_reposicoes_mes INT NOT NULL DEFAULT 2,
    ADD COLUMN IF NOT EXISTS antecedencia_reposicao_horas INT NOT NULL DEFAULT 24;
