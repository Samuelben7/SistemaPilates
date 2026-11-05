-- =============================================================================
-- Notificações de assinatura + bloqueio automático (15 dias)
-- =============================================================================

-- Coluna extra na subscription: bloqueio + último aviso enviado.
ALTER TABLE subscription
  ADD COLUMN IF NOT EXISTS bloqueada_em         TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ultima_notif_enviada VARCHAR(40),
  ADD COLUMN IF NOT EXISTS ultima_notif_em      TIMESTAMPTZ;

-- Config: quantos dias de graça antes do bloqueio (default 15, configurável por estudio via estudio).
-- Já existe `estudio.max_reposicoes_mes` (que é outra coisa). Vou usar uma constante no servidor
-- (DIA_GRACA_PADRAO = 15) — fácil de mudar depois.

-- Log de notificações enviadas (pra não enviar 2x a mesma no dia, dedup).
CREATE TABLE IF NOT EXISTS subscription_notification (
  id                BIGSERIAL PRIMARY KEY,
  subscription_id   BIGINT NOT NULL REFERENCES subscription(id) ON DELETE CASCADE,
  -- 'aviso_1d', 'vencimento_hoje', 'atrasado_7d', 'atrasado_15d_bloqueio'
  tipo              VARCHAR(40) NOT NULL,
  enviado_em        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Asaas payment_id da cobrança notificada (se houver)
  asaas_payment_id  TEXT,
  CONSTRAINT sub_notif_unique UNIQUE (subscription_id, tipo)
);
