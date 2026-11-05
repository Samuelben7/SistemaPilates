-- Por padrão toda matrícula pede evolução (estúdio de pilates/fisio).
-- Assim, ao marcar a aula como dada, a sessão aparece nas pendências de evolução.
ALTER TABLE matricula_plano ALTER COLUMN precisa_evolucao SET DEFAULT true;
UPDATE matricula_plano SET precisa_evolucao = true WHERE precisa_evolucao = false;
