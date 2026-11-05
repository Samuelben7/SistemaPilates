-- Vínculo de reposição: a aula de reposição aponta para a ausência (crédito) que a originou.
-- Um crédito (ausência com permite_reposicao=true) é considerado CONSUMIDO quando
-- existe uma aula com reposicao_de_id = id da ausência.

ALTER TABLE aula_ministrada
    ADD COLUMN IF NOT EXISTS reposicao_de_id BIGINT
        REFERENCES aula_ministrada(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_aula_reposicao_de ON aula_ministrada(reposicao_de_id);
