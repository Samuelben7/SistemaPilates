-- Adiciona status 'expirada' e 'sem_resposta' ao enum de substituicao.
-- 'expirada' = data passou e ninguém respondeu.
-- 'sem_resposta' = sinônimo manual (ambos significam "venceu sem resposta").

ALTER TABLE substituicao DROP CONSTRAINT IF EXISTS substituicao_status_check;

ALTER TABLE substituicao ADD CONSTRAINT substituicao_status_check
  CHECK (status IN ('aberta','pendente','aceita','recusada','cancelada','expirada','sem_resposta'));

-- Expira as que já passaram
UPDATE substituicao
   SET status = 'expirada',
       respondido_em = NOW()
 WHERE data < CURRENT_DATE
   AND status IN ('aberta', 'pendente');
