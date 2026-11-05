-- A dona pode marcar a aula de amanhã como dada; a evolução dessa sessão
-- também é permitida. A validação da API limita a no máximo amanhã.
ALTER TABLE evolucao DROP CONSTRAINT IF EXISTS ck_evolucao_data_sessao;
ALTER TABLE evolucao
  ADD CONSTRAINT ck_evolucao_data_sessao
  CHECK (data_sessao <= CURRENT_DATE + 1);
