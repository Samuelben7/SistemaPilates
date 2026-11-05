-- =============================================================================
-- Credenciais Asaas (escopo admin e estudio)
-- =============================================================================
-- 1 escopo:  'admin'  → token da PLATAFORMA (você) usado quando o estúdio
--                      não tem o próprio. White-label: você recebe a grana
--                      de TODOS os estúdios que não integrarem Asaas próprio.
-- 2 escopo:  'estudio'→ token do ESTÚDIO. Se existir, é usado para criar
--                      customer + subscription no Asaas DAQUELE estúdio.
--
-- O token é guardado CRIPTOGRAFADO (AES-256-GCM) com a chave em
-- ASAAS_ENCRYPTION_KEY (env). O nonce (12 bytes) é guardado junto.
-- =============================================================================

CREATE TABLE IF NOT EXISTS asaas_credential (
  id                  BIGSERIAL PRIMARY KEY,
  -- 'admin' (uma linha, estudio_id NULL) ou 'estudio' (estudio_id NOT NULL).
  escopo              VARCHAR(10) NOT NULL CHECK (escopo IN ('admin', 'estudio')),
  estudio_id          BIGINT REFERENCES estudio(id) ON DELETE CASCADE,
  -- 'sandbox' ou 'production'. Define a base URL do Asaas.
  ambiente            VARCHAR(15) NOT NULL DEFAULT 'sandbox'
                        CHECK (ambiente IN ('sandbox', 'production')),
  -- Texto cifrado: nonce (12B) || ciphertext || tag (16B), tudo em base64.
  api_key_criptografada TEXT NOT NULL,
  nonce_b64           TEXT NOT NULL,
  -- Quem cadastrou (admin ou estudio user)
  cadastrado_por_id   BIGINT REFERENCES usuario(id) ON DELETE SET NULL,
  -- Quando testa conexão (último ping ok)
  ultimo_ping_em       TIMESTAMPTZ,
  ultimo_ping_ok       BOOLEAN,
  ativo               BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em       TIMESTAMPTZ NOT NULL DEFAULT NOW()
  -- 1 credencial admin (no máximo) e 1 por estudio.
  -- Constraint UNIQUE DEFERRABLE não pode ser usado pelo ON CONFLICT,
  -- então criamos como partial unique index separado (abaixo).
);

-- Partial unique pra estúdio: garante 1 credencial por estudio
CREATE UNIQUE INDEX IF NOT EXISTS asaas_credential_estudio_uniq
  ON asaas_credential (estudio_id) WHERE escopo = 'estudio';

-- Partial unique pra admin: garante 1 credencial admin (no máximo).
-- (usado pelo ON CONFLICT (escopo) WHERE escopo='admin')
CREATE UNIQUE INDEX IF NOT EXISTS asaas_credential_admin_uniq
  ON asaas_credential (escopo) WHERE escopo = 'admin';

-- Quando escopo='admin', estudio_id DEVE ser NULL; quando 'estudio', NOT NULL.
ALTER TABLE asaas_credential
  ADD CONSTRAINT asaas_cred_admin_ou_estudio_chk
  CHECK (
    (escopo = 'admin'  AND estudio_id IS NULL) OR
    (escopo = 'estudio' AND estudio_id IS NOT NULL)
  );

-- View conveniente pro admin ver quais estúdios já integraram Asaas
CREATE OR REPLACE VIEW asaas_credential_summary AS
SELECT
  c.id, c.escopo, c.estudio_id, c.ambiente, c.ultimo_ping_em, c.ultimo_ping_ok, c.ativo, c.criado_em,
  CASE WHEN c.escopo = 'admin' THEN 'PLATAFORMA' ELSE e.nome END AS owner_nome,
  CASE WHEN c.escopo = 'admin' THEN NULL ELSE e.owner_id END AS estudio_owner_id
FROM asaas_credential c
LEFT JOIN estudio e ON e.id = c.estudio_id;
