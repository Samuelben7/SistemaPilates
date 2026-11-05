CREATE INDEX IF NOT EXISTS idx_aula_mp_data
  ON aula_ministrada (matricula_plano_id, data_aula DESC);

CREATE INDEX IF NOT EXISTS idx_mp_aluno_status
  ON matricula_plano (aluno_id, status);
