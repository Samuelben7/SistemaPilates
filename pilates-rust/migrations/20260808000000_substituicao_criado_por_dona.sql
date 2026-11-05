-- `criado_por_dona` na substituição.
--
-- O handler (`crates/http/src/handlers/substituicoes.rs`) já grava e lê esta
-- coluna desde a versão em produção, mas ela nunca foi criada — toda tentativa
-- de criar substituição voltava 500 com
-- `column "criado_por_dona" of relation "substituicao" does not exist`.
--
-- Para que serve: quando é a DONA quem cria a substituição, o aceite pode furar
-- o limite de lotação da turma. Pedido feito por instrutora não tem essa
-- exceção. Guardar no registro (em vez de reconsultar o papel de quem criou)
-- preserva a decisão mesmo que a pessoa mude de papel depois.
--
-- DEFAULT FALSE porque a ausência da marca significa "pedido comum": é a
-- exceção que precisa ser explícita, nunca o contrário.

ALTER TABLE substituicao
    ADD COLUMN IF NOT EXISTS criado_por_dona BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN substituicao.criado_por_dona IS
    'Criada pela dona do estúdio; permite aceitar mesmo com a turma lotada.';
