---
name: saas-admin
description: Plataforma SaaS (admin) + integração Asaas — tokens criptografados, subscriptions, change-plan, white-label
metadata:
  type: project
---

Plataforma SaaS do mova (você é `contato@yoursystem.dev.br`, tipo='admin'):

**Credenciais Asaas (CRIPTOGRAFADAS)**
- Tabela `asaas_credential` (escopo `admin` | `estudio`, 1 por escopo).
- `api_key_criptografada` (TEXT) + `nonce_b64` (TEXT) — cifradas com AES-256-GCM.
- Chave mestra em `ASAAS_ENCRYPTION_KEY` (env, 32 bytes hex OU base64).
- Endpoints: `GET/PUT/DELETE /api/admin/asaas-credential` (admin) + `GET/PUT/DELETE /api/finance/asaas-credential` (estudio).
- `services::asaas_credentials::lookup_for_admin()` / `lookup_for_estudio()` → cache Redis 1h. PUT invalida.
- Front: `AdminAsaasConfigScreen` (admin põe o dele) + botão "Credencial Asaas" no EstudioFinanceScreen (estudio põe o dele).
- `services::asaas_credentials::generate_key_hex()` — gera uma chave nova (uso: `openssl rand -hex 32`).

**Modo "white-label"**
- Se o estúdio NÃO tem credencial própria, o sistema cai automaticamente na credencial admin (se essa existir).
- A grana de TODOS os estúdios que não integraram vem pra sua conta Asaas.

**Subscription (assinatura do estúdio)**
- Tabela `subscription` (estudio_id, plan_id, status, valor_mensal, asaas_subscription_id, asaas_customer_id).
- `subscription_ativa_uniq` partial: 1 ativa por estudio (status IN pendente/ativa/atrasada/trial).
- Endpoints admin: GET/POST `/api/admin/subscriptions`, PATCH/DELETE `/api/admin/subscriptions/{id}`, **POST `/api/admin/subscriptions/{id}/change-plan`**.
- **change-plan** cancela a sub atual + cria nova. Preserva histórico. Se Asaas configurado, cancela a antiga e cria nova lá também.
- Front: botão "🔄 Mudar plano" no card do estúdio (só se tem subscription ativa).

**Planos (saas_plan)**
- Tabela `saas_plan` (nome, valor_mensal, limite_alunos, limite_estudios, asaas_product_id).
- Endpoints: GET/POST `/api/admin/saas-plans`, PATCH `/api/admin/saas-plans/{id}`.
- Front: `AdminPlansScreen` (lista + criar + editar com modal).

**Triagem de inativação automática (TODO)**
- Subscription `atrasada` deve suspender o estúdio (`estudio.ativo = FALSE`) e mandar notificação.

**White-label (futuro)**: se o estúdio não tem credencial própria + admin também não tem, `state.asaas` é None → billing desabilitado mas app continua rodando.

Ver [[pilates-rust-refactor]] e [[rbac-permissoes]].
