-- Configurações de notificação por estúdio (opt-out; default TRUE).
-- Cada toggle desliga um tipo de push globalmente para o estúdio. A dona
-- controla em Configuracoes → "Notificações" no app.
ALTER TABLE estudio
  ADD COLUMN IF NOT EXISTS notif_aluno_faltou          BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notif_aluno_marcou_ausencia BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notif_reposicao_agendada    BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notif_plano_vencendo        BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notif_aula_finalizada       BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notif_aniversariantes       BOOLEAN NOT NULL DEFAULT TRUE;
