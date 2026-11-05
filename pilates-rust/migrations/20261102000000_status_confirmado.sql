-- Novo status do aluno: confirmou presença pelo app/notificação, mas a aula
-- ainda precisa ser finalizada pela instrutora ou pela dona para contar no
-- financeiro.
ALTER TABLE aula_ministrada DROP CONSTRAINT IF EXISTS aula_ministrada_status_check;

ALTER TABLE aula_ministrada ADD CONSTRAINT aula_ministrada_status_check
  CHECK (status IN ('aguardando','confirmado','finalizada','nao_compareceu','ausencia_justificada','ausencia_profissional'));
