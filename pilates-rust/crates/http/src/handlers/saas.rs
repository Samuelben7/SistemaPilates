//! Handlers SaaS (admin) + financeiro da empresa (estúdio) + pagamentos
//! manuais de matrícula.
//!
//! Tudo gated por AuthUser:
//! - `/api/admin/...`  → `user.is_admin()` (só o admin da plataforma)
//! - `/api/finance/...` → `user.is_owner()` (escopo do estúdio)
//! - `/api/payments/manual/...` → `user.is_owner()`

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{NaiveDate, Utc};
use serde::Deserialize;
use serde_json::json;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

// =============================================================================
// SAAS PLANS (admin)
// =============================================================================

#[derive(Debug, Deserialize)]
pub struct SaasPlanInput {
    pub nome: String,
    pub descricao: Option<String>,
    pub valor_mensal: rust_decimal::Decimal,
    pub limite_alunos: Option<i32>,
    pub limite_estudios: Option<i32>,
}

/// GET /api/admin/saas-plans
pub async fn list_plans(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let plans: Vec<db::schema::DbSaasPlan> =
        sqlx::query_as("SELECT * FROM saas_plan ORDER BY valor_mensal ASC")
            .fetch_all(&state.pool.inner)
            .await?;
    Ok(Json(json!(plans)))
}

/// POST /api/admin/saas-plans
pub async fn create_plan(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SaasPlanInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_admin()?;
    let p: db::schema::DbSaasPlan = sqlx::query_as(
        r#"INSERT INTO saas_plan (nome, descricao, valor_mensal, limite_alunos, limite_estudios, ativo)
           VALUES ($1, $2, $3, $4, $5, TRUE) RETURNING *"#,
    )
    .bind(&body.nome)
    .bind(&body.descricao)
    .bind(body.valor_mensal)
    .bind(body.limite_alunos)
    .bind(body.limite_estudios)
    .fetch_one(&state.pool.inner).await?;
    Ok((StatusCode::CREATED, Json(json!(p))))
}

/// PATCH /api/admin/saas-plans/{id}
pub async fn patch_plan(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<SaasPlanInput>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let p: db::schema::DbSaasPlan = sqlx::query_as(
        r#"UPDATE saas_plan SET
            nome = COALESCE($2, nome),
            descricao = COALESCE($3, descricao),
            valor_mensal = COALESCE($4, valor_mensal),
            limite_alunos = COALESCE($5, limite_alunos),
            limite_estudios = COALESCE($6, limite_estudios),
            atualizado_em = NOW()
           WHERE id = $1 RETURNING *"#,
    )
    .bind(id)
    .bind(&body.nome)
    .bind(&body.descricao)
    .bind(body.valor_mensal)
    .bind(body.limite_alunos)
    .bind(body.limite_estudios)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok(Json(json!(p)))
}

// =============================================================================
// SUBSCRIPTIONS (admin) — assinatura de cada estúdio
// =============================================================================

/// GET /api/admin/subscriptions
pub async fn list_subs(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let subs: Vec<db::schema::DbSubscription> = sqlx::query_as(
        r#"SELECT s.*, e.nome AS estudio_nome, p.nome AS plan_nome
           FROM subscription s
           JOIN estudio e ON e.id = s.estudio_id
           JOIN saas_plan p ON p.id = s.plan_id
           ORDER BY s.criado_em DESC"#,
    )
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(json!(subs)))
}

#[derive(Debug, Deserialize)]
pub struct SubscriptionInput {
    pub estudio_id: i64,
    pub plan_id: i64,
    pub valor_mensal: rust_decimal::Decimal,
    pub data_inicio: NaiveDate,
    pub proxima_cobranca: Option<NaiveDate>,
    pub periodicidade: Option<String>, // mensal|trimestral|semestral|anual
}

/// POST /api/admin/subscriptions — cria assinatura (chama Asaas se disponível)
pub async fn create_sub(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SubscriptionInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_admin()?;

    // 0) Cancela sub antiga no Asaas (se houver) — evita 2 subscriptions ativas
    let asaas = asaas_for_platform(&state).await;
    if let Some(asaas) = asaas.as_ref() {
        let old_asaas_sub: Option<String> = sqlx::query_scalar(
            "SELECT asaas_subscription_id FROM subscription
             WHERE estudio_id = $1 AND status IN ('pendente','ativa','atrasada','trial')",
        )
        .bind(body.estudio_id)
        .fetch_optional(&state.pool.inner)
        .await?
        .flatten();
        if let Some(asaas_id) = old_asaas_sub {
            let _ = asaas.cancel_subscription(&asaas_id).await;
        }
    }

    // 1) Cria customer no Asaas (se configurado)
    let mut asaas_customer_id: Option<String> = None;
    let mut asaas_sub_id: Option<String> = None;
    let periodicidade = body
        .periodicidade
        .as_deref()
        .unwrap_or("mensal")
        .to_string();
    let asaas_cycle = match periodicidade.as_str() {
        "anual" => "YEARLY",
        _ => "MONTHLY",
    };
    if let Some(asaas) = asaas.as_ref() {
        // Estúdio vira customer no Asaas. cpfCnpj + name são required
        // (per doc do Asaas). Pega do estudio; se vazio, tenta do owner.
        let (estudio_nome, estudio_cpf_cnpj, estudio_email): (
            String,
            Option<String>,
            Option<String>,
        ) = sqlx::query_as(
            "SELECT e.nome,
                        COALESCE(NULLIF(e.cnpj, ''), u.cpf_cnpj) AS cpf_cnpj,
                        u.email
                 FROM estudio e JOIN usuario u ON u.id = e.owner_id
                 WHERE e.id = $1",
        )
        .bind(body.estudio_id)
        .fetch_one(&state.pool.inner)
        .await?;
        // Asaas exige cpfCnpj. Se nem estudio nem owner tem, loga warning e
        // continua (vai dar erro do Asaas — mas pelo menos o stack trace fica claro).
        let cpf_cnpj = match estudio_cpf_cnpj {
            Some(c) if !c.trim().is_empty() => c,
            _ => {
                tracing::warn!(
                    "[ASAAS] estudio {} sem cpf_cnpj — subscription vai falhar no Asaas. Adicione CNPJ no estudio antes de criar assinatura.",
                    body.estudio_id
                );
                "00000000000000".to_string()
            }
        };
        let mut customer_body = json!({
            "name": estudio_nome,
            "cpfCnpj": cpf_cnpj,
            "externalReference": format!("estudio:{}", body.estudio_id),
        });
        if let Some(e) = estudio_email {
            customer_body["email"] = json!(e);
        }
        if let Ok(cid) = asaas.create_customer(customer_body).await {
            asaas_customer_id = Some(cid.clone());
            // 2) Cria subscription
            let plan_id_asaas: Option<String> =
                sqlx::query_scalar("SELECT asaas_product_id FROM saas_plan WHERE id = $1")
                    .bind(body.plan_id)
                    .fetch_optional(&state.pool.inner)
                    .await?
                    .flatten();
            if plan_id_asaas.is_some() {
                let sub_body = json!({
                    "customer": cid,
                    // BOLETO: cliente recebe boleto e tem 3 dias úteis
                    // após o vencimento para pagar (o grace period é gerenciado
                    // no nosso banco via webhook PAYMENT_OVERDUE + suspend).
                    // Pode virar PIX/CREDIT_CARD depois (TODO).
                    "billingType": "BOLETO",
                    "value": body.valor_mensal,
                    "nextDueDate": body.proxima_cobranca.unwrap_or(body.data_inicio).to_string(),
                    "cycle": asaas_cycle,
                    "description": format!("mova assinatura - plano {}", body.plan_id),
                });
                if let Ok(s) = asaas.create_subscription(sub_body).await {
                    asaas_sub_id = Some(s.id);
                }
            }
        }
    }

    // 3) Cancela QUALQUER sub ativa do estudio (1 ativa por estudio)
    sqlx::query(
        "UPDATE subscription SET status = 'cancelada', data_cancelamento = CURRENT_DATE, atualizado_em = NOW()
         WHERE estudio_id = $1 AND status IN ('pendente', 'ativa', 'atrasada', 'trial')"
    )
    .bind(body.estudio_id)
    .execute(&state.pool.inner).await?;

    // 4) Grava no banco
    let sub: db::schema::DbSubscription = sqlx::query_as(
        r#"INSERT INTO subscription
            (estudio_id, plan_id, status, valor_mensal, data_inicio, proxima_cobranca,
             periodicidade, asaas_subscription_id, asaas_customer_id)
           VALUES ($1, $2, 'pendente', $3, $4, $5, $6, $7, $8) RETURNING *"#,
    )
    .bind(body.estudio_id)
    .bind(body.plan_id)
    .bind(body.valor_mensal)
    .bind(body.data_inicio)
    .bind(body.proxima_cobranca.unwrap_or(body.data_inicio))
    .bind(&periodicidade)
    .bind(asaas_sub_id)
    .bind(asaas_customer_id)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok((StatusCode::CREATED, Json(json!(sub))))
}

#[derive(Debug, Deserialize)]
pub struct SubPatch {
    pub status: Option<String>,
    pub proxima_cobranca: Option<NaiveDate>,
}

pub async fn patch_sub(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<SubPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let s: db::schema::DbSubscription = sqlx::query_as(
        r#"UPDATE subscription SET
            status = COALESCE($2, status),
            proxima_cobranca = COALESCE($3, proxima_cobranca),
            atualizado_em = NOW()
           WHERE id = $1 RETURNING *"#,
    )
    .bind(id)
    .bind(body.status)
    .bind(body.proxima_cobranca)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok(Json(json!(s)))
}

/// DELETE /api/admin/subscriptions/{id} — cancela no Asaas + marca cancelada
pub async fn cancel_sub(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    user.require_admin()?;
    if let Some(asaas) = asaas_for_platform(&state).await {
        let asaas_id: Option<String> =
            sqlx::query_scalar("SELECT asaas_subscription_id FROM subscription WHERE id = $1")
                .bind(id)
                .fetch_optional(&state.pool.inner)
                .await?
                .flatten();
        if let Some(aid) = asaas_id {
            let _ = asaas.cancel_subscription(&aid).await;
        }
    }
    sqlx::query(
        "UPDATE subscription SET status = 'cancelada', data_cancelamento = CURRENT_DATE, atualizado_em = NOW() WHERE id = $1"
    )
    .bind(id)
    .execute(&state.pool.inner).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    left.iter()
        .zip(right)
        .fold(0u8, |diff, (a, b)| diff | (a ^ b))
        == 0
}

/// POST /api/admin/subscriptions/webhook — recebe webhook do Asaas
/// Atualiza status da subscription conforme evento (PAYMENT_RECEIVED, etc).
/// Em produção, VALIDAR token do webhook contra `state.asaas.webhook_token`.
pub async fn asaas_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> ApiResult<StatusCode> {
    let expected = std::env::var("ASAAS_WEBHOOK_TOKEN")
        .ok()
        .filter(|token| !token.is_empty())
        .ok_or(crate::errors::ApiError::Unauthorized)?;
    let provided = headers
        .get("asaas-access-token")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
        return Err(crate::errors::ApiError::Unauthorized);
    }
    let event = body["event"].as_str().unwrap_or("");
    let subscription_id = body["subscription"].as_str().unwrap_or("");
    let payment_status = body["payment"]["status"].as_str().unwrap_or("");
    tracing::info!(
        "[ASAAS-WEBHOOK] event={event} subscription={subscription_id} payment={payment_status}"
    );

    match event {
        "PAYMENT_RECEIVED" | "PAYMENT_CONFIRMED" => {
            // Marca como ativa
            sqlx::query(
                "UPDATE subscription SET status = 'ativa', atualizado_em = NOW() WHERE asaas_subscription_id = $1"
            )
            .bind(subscription_id)
            .execute(&state.pool.inner).await?;
            // Lança receita
            let (estudio_id, valor): (i64, rust_decimal::Decimal) = sqlx::query_as(
                "SELECT estudio_id, valor_mensal FROM subscription WHERE asaas_subscription_id = $1"
            )
            .bind(subscription_id)
            .fetch_one(&state.pool.inner).await?;
            let hoje = Utc::now().date_naive();
            let competencia = serde_json::to_value(hoje).ok();
            sqlx::query(
                r#"INSERT INTO saas_revenue
                  (subscription_id, estudio_id, valor, data_pagamento, competencia, metodo, asaas_payment_id)
                  VALUES ((SELECT id FROM subscription WHERE asaas_subscription_id = $1), $2, $3, $4, $4, 'asaas', $5)"#,
            )
            .bind(subscription_id)
            .bind(estudio_id)
            .bind(valor)
            .bind(hoje)
            .bind(body["payment"]["id"].as_str().unwrap_or(""))
            .execute(&state.pool.inner).await?;
            let _ = competencia;
        }
        "PAYMENT_OVERDUE" => {
            sqlx::query(
                "UPDATE subscription SET status = 'atrasada', atualizado_em = NOW() WHERE asaas_subscription_id = $1"
            )
            .bind(subscription_id)
            .execute(&state.pool.inner).await?;
        }
        _ => {}
    }
    Ok(StatusCode::OK)
}

// =============================================================================
// SAAS FINANCE (admin) — receitas e despesas DO APP
// =============================================================================

/// POST /api/admin/subscription-tick — força a rotina de notificações
/// de assinatura (1d antes, hoje, +7d, +15d bloqueio). Útil pra teste
/// ou se o scheduler atrasar. Idempotente (dedup por tipo).
pub async fn run_subscription_tick(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    services::subscription_notifier::tick(&state.pool.inner, &state.push_queue)
        .await
        .map_err(crate::errors::ApiError::from)?;
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM subscription_notification WHERE enviado_em > NOW() - INTERVAL '5 minutes'")
        .fetch_one(&state.pool.inner).await
        .unwrap_or(0);
    Ok(Json(serde_json::json!({
        "ok": true,
        "notifs_enviadas_ultimos_5min": count,
    })))
}

/// GET /api/admin/saas-finance — KPIs + lista
pub async fn saas_finance(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let (receitas,): (Option<rust_decimal::Decimal>,) =
        sqlx::query_as::<_, (Option<rust_decimal::Decimal>,)>(
            "SELECT COALESCE(SUM(valor), 0)::numeric FROM saas_revenue",
        )
        .fetch_optional(&state.pool.inner)
        .await?
        .unwrap_or((Some(rust_decimal::Decimal::ZERO),));
    let (despesas,): (Option<rust_decimal::Decimal>,) =
        sqlx::query_as::<_, (Option<rust_decimal::Decimal>,)>(
            "SELECT COALESCE(SUM(valor), 0)::numeric FROM saas_expense",
        )
        .fetch_optional(&state.pool.inner)
        .await?
        .unwrap_or((Some(rust_decimal::Decimal::ZERO),));
    let receitas_l: Vec<db::schema::DbSaasRevenue> =
        sqlx::query_as("SELECT * FROM saas_revenue ORDER BY data_pagamento DESC LIMIT 100")
            .fetch_all(&state.pool.inner)
            .await?;
    let despesas_l: Vec<db::schema::DbSaasExpense> =
        sqlx::query_as("SELECT * FROM saas_expense ORDER BY data_pagamento DESC LIMIT 100")
            .fetch_all(&state.pool.inner)
            .await?;
    Ok(Json(json!({
        "receitas_total": receitas.unwrap_or(rust_decimal::Decimal::ZERO),
        "despesas_total": despesas.unwrap_or(rust_decimal::Decimal::ZERO),
        "lucro": (receitas.unwrap_or(rust_decimal::Decimal::ZERO)) - (despesas.unwrap_or(rust_decimal::Decimal::ZERO)),
        "receitas": receitas_l,
        "despesas": despesas_l,
    })))
}

#[derive(Debug, Deserialize)]
pub struct SaasExpenseInput {
    pub categoria: String,
    pub descricao: String,
    pub valor: rust_decimal::Decimal,
    pub data_pagamento: NaiveDate,
    pub observacoes: Option<String>,
}

pub async fn create_saas_expense(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SaasExpenseInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_admin()?;
    let e: db::schema::DbSaasExpense = sqlx::query_as(
        r#"INSERT INTO saas_expense (categoria, descricao, valor, data_pagamento, observacoes)
           VALUES ($1, $2, $3, $4, $5) RETURNING *"#,
    )
    .bind(&body.categoria)
    .bind(&body.descricao)
    .bind(body.valor)
    .bind(body.data_pagamento)
    .bind(&body.observacoes)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok((StatusCode::CREATED, Json(json!(e))))
}

// =============================================================================
// FINANCEIRO DA EMPRESA (estudio) — despesas + pagamento manual de matrícula
// =============================================================================

#[derive(Debug, Deserialize)]
pub struct EstudioExpenseInput {
    pub categoria: String,
    pub descricao: String,
    pub valor: rust_decimal::Decimal,
    pub data_pagamento: NaiveDate,
    pub observacoes: Option<String>,
}

/// GET /api/finance/estudio/expenses
pub async fn list_estudio_expenses(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let list: Vec<db::schema::DbEstudioExpense> = sqlx::query_as(
        "SELECT * FROM estudio_expense WHERE estudio_id = $1 ORDER BY data_pagamento DESC",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(json!(list)))
}

/// POST /api/finance/estudio/expenses
pub async fn create_estudio_expense(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<EstudioExpenseInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let e: db::schema::DbEstudioExpense = sqlx::query_as(
        r#"INSERT INTO estudio_expense (estudio_id, categoria, descricao, valor, data_pagamento, observacoes, registrado_por_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *"#,
    )
    .bind(eid)
    .bind(&body.categoria)
    .bind(&body.descricao)
    .bind(body.valor)
    .bind(body.data_pagamento)
    .bind(&body.observacoes)
    .bind(user.user_id)
    .fetch_one(&state.pool.inner).await?;
    Ok((StatusCode::CREATED, Json(json!(e))))
}

/// PATCH /api/finance/estudio/expenses/{id} — editar despesa (escopo do estúdio).
pub async fn update_estudio_expense(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<EstudioExpenseInput>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let e: Option<db::schema::DbEstudioExpense> = sqlx::query_as(
        r#"UPDATE estudio_expense
             SET categoria = $1, descricao = $2, valor = $3, data_pagamento = $4, observacoes = $5
           WHERE id = $6 AND estudio_id = $7
           RETURNING *"#,
    )
    .bind(&body.categoria)
    .bind(&body.descricao)
    .bind(body.valor)
    .bind(body.data_pagamento)
    .bind(&body.observacoes)
    .bind(id)
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?;
    let e = e.ok_or_else(|| crate::errors::ApiError::NotFound("Despesa não encontrada".into()))?;
    Ok(Json(json!(e)))
}

/// DELETE /api/finance/estudio/expenses/{id} — remover despesa (escopo do estúdio).
pub async fn delete_estudio_expense(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let res = sqlx::query("DELETE FROM estudio_expense WHERE id = $1 AND estudio_id = $2")
        .bind(id)
        .bind(eid)
        .execute(&state.pool.inner)
        .await?;
    if res.rows_affected() == 0 {
        return Err(crate::errors::ApiError::NotFound(
            "Despesa não encontrada".into(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct ManualPaymentInput {
    pub matricula_plano_id: i64,
    pub valor: rust_decimal::Decimal,
    pub data_pagamento: NaiveDate,
    pub metodo: Option<String>,
    pub observacoes: Option<String>,
}

/// POST /api/finance/manual-payments
pub async fn create_manual_payment(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ManualPaymentInput>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    // Confere que a matrícula é DO estúdio (estudio_id fica no plano, não na matrícula).
    let dono: Option<i64> = sqlx::query_scalar(
        "SELECT p.estudio_id FROM matricula_plano mp JOIN plano p ON p.id = mp.plano_id WHERE mp.id = $1"
    )
    .bind(body.matricula_plano_id)
    .fetch_optional(&state.pool.inner).await?;
    match dono {
        Some(est) if est == eid => {}
        Some(_) => {
            return Err(crate::errors::ApiError::Forbidden(
                "Matrícula de outro estúdio".into(),
            ))
        }
        None => {
            return Err(crate::errors::ApiError::NotFound(
                "Matrícula não encontrada".into(),
            ))
        }
    }
    let p: db::schema::DbManualPayment = sqlx::query_as(
        r#"INSERT INTO manual_payment
            (matricula_plano_id, valor, data_pagamento, metodo, observacoes, registrado_por_id)
           VALUES ($1, $2, $3, COALESCE($4, 'dinheiro'), $5, $6) RETURNING *"#,
    )
    .bind(body.matricula_plano_id)
    .bind(body.valor)
    .bind(body.data_pagamento)
    .bind(body.metodo)
    .bind(&body.observacoes)
    .bind(user.user_id)
    .fetch_one(&state.pool.inner)
    .await?;
    let _ = eid;
    Ok((StatusCode::CREATED, Json(json!(p))))
}

/// GET /api/finance/manual-payments?matricula_plano_id=N
pub async fn list_manual_payments(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<ManualPaymentQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let list: Vec<db::schema::DbManualPayment> = if let Some(mp) = q.matricula_plano_id {
        sqlx::query_as(
            r#"SELECT mp.* FROM manual_payment mp
               JOIN matricula_plano m ON m.id = mp.matricula_plano_id
               JOIN plano p ON p.id = m.plano_id
               WHERE p.estudio_id = $1 AND mp.matricula_plano_id = $2
               ORDER BY data_pagamento DESC"#,
        )
        .bind(eid)
        .bind(mp)
        .fetch_all(&state.pool.inner)
        .await?
    } else {
        sqlx::query_as(
            r#"SELECT mp.* FROM manual_payment mp
               JOIN matricula_plano m ON m.id = mp.matricula_plano_id
               JOIN plano p ON p.id = m.plano_id
               WHERE p.estudio_id = $1
               ORDER BY data_pagamento DESC"#,
        )
        .bind(eid)
        .fetch_all(&state.pool.inner)
        .await?
    };
    Ok(Json(json!(list)))
}

#[derive(Debug, Deserialize)]
pub struct ManualPaymentQuery {
    pub matricula_plano_id: Option<i64>,
}

// =============================================================================
// ASAAS CREDENTIALS (token criptografado por escopo)
// =============================================================================

#[derive(Debug, Deserialize)]
pub struct CredInput {
    pub ambiente: String, // 'sandbox' | 'production'
    pub api_key: String,  // plain text, vai ser cifrado
}

/// GET /api/admin/asaas-credential
/// Devolve info (SEM o token) da credencial admin atual.
pub async fn admin_get_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let row: Option<(
        i64,
        String,
        String,
        Option<i64>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<bool>,
        bool,
        chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        "SELECT id, escopo, ambiente, estudio_id, ultimo_ping_em, ultimo_ping_ok, ativo, criado_em
         FROM asaas_credential WHERE escopo = 'admin' LIMIT 1",
    )
    .fetch_optional(&state.pool.inner)
    .await?;
    Ok(Json(
        serde_json::to_value(&row).unwrap_or(serde_json::Value::Null),
    ))
}

/// PUT /api/admin/asaas-credential
/// Cria ou atualiza a credencial ADMIN. Cifra o token e testa a conexão
/// no Asaas antes de persistir.
pub async fn admin_put_credential(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CredInput>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    if body.api_key.trim().is_empty() {
        return Err(crate::errors::ApiError::BadRequest("api_key vazia".into()));
    }
    if !["sandbox", "production"].contains(&body.ambiente.as_str()) {
        return Err(crate::errors::ApiError::BadRequest(
            "ambiente deve ser 'sandbox' ou 'production'".into(),
        ));
    }

    // Cifra
    let (cript, nonce) = services::asaas_credentials::encrypt_api_key(&body.api_key)
        .map_err(crate::errors::ApiError::from)?;

    // Testa conexão (best-effort)
    let (ping_ok, _) = match &state.asaas {
        Some(client) => {
            // Cria um cliente temporário com o token recebido, sem persistir.
            let tmp = services::asaas_client::AsaasClient::new(
                body.api_key.clone(),
                body.ambiente == "sandbox",
                None,
            );
            let res = tmp.ping().await;
            (res.is_ok(), res.unwrap_or_default())
        }
        None => (false, "Asaas não configurado no servidor".to_string()),
    };

    // Upsert
    let q = sqlx::query(
        r#"
        INSERT INTO asaas_credential (escopo, estudio_id, ambiente, api_key_criptografada, nonce_b64,
                                     cadastrado_por_id, ultimo_ping_em, ultimo_ping_ok, ativo, criado_em, atualizado_em)
        VALUES ('admin', NULL, $1, $2, $3, $4, NOW(), $5, TRUE, NOW(), NOW())
        ON CONFLICT (escopo) WHERE escopo = 'admin'
        DO UPDATE SET ambiente = EXCLUDED.ambiente,
                      api_key_criptografada = EXCLUDED.api_key_criptografada,
                      nonce_b64 = EXCLUDED.nonce_b64,
                      cadastrado_por_id = EXCLUDED.cadastrado_por_id,
                      ultimo_ping_em = NOW(),
                      ultimo_ping_ok = EXCLUDED.ultimo_ping_ok,
                      ativo = TRUE,
                      atualizado_em = NOW()
        "#,
    );
    q.bind(&body.ambiente)
        .bind(&cript)
        .bind(&nonce)
        .bind(user.user_id)
        .bind(ping_ok)
        .execute(&state.pool.inner)
        .await?;

    // Invalida cache pra o próximo lookup pegar a versão nova
    services::asaas_credentials::invalidate_admin(&state.cache).await;

    tracing::info!(
        "[ADMIN] credencial Asaas admin atualizada por user={} ping_ok={}",
        user.user_id,
        ping_ok
    );
    Ok(Json(serde_json::json!({
        "ping_ok": ping_ok,
        "message": if ping_ok { "Conexão ok — Asaas respondeu" } else { "Token salvo, mas o ping falhou. Confira sandbox/produção." },
    })))
}

/// DELETE /api/admin/asaas-credential
pub async fn admin_delete_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<StatusCode> {
    user.require_admin()?;
    sqlx::query("DELETE FROM asaas_credential WHERE escopo = 'admin'")
        .execute(&state.pool.inner)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/finance/asaas-credential (estudio vê a sua)
pub async fn estudio_get_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let row: Option<(
        i64,
        String,
        String,
        Option<i64>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<bool>,
        bool,
        chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        "SELECT id, escopo, ambiente, estudio_id, ultimo_ping_em, ultimo_ping_ok, ativo, criado_em
         FROM asaas_credential WHERE escopo = 'estudio' AND estudio_id = $1 LIMIT 1",
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?;
    Ok(Json(
        serde_json::to_value(&row).unwrap_or(serde_json::Value::Null),
    ))
}

/// PUT /api/finance/asaas-credential (estudio salva o seu)
pub async fn estudio_put_credential(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CredInput>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    if body.api_key.trim().is_empty() {
        return Err(crate::errors::ApiError::BadRequest("api_key vazia".into()));
    }
    let (cript, nonce) = services::asaas_credentials::encrypt_api_key(&body.api_key)
        .map_err(crate::errors::ApiError::from)?;

    // Testa conexão (best-effort)
    let ping_ok = match &state.asaas {
        Some(_) => {
            let tmp = services::asaas_client::AsaasClient::new(
                body.api_key.clone(),
                body.ambiente == "sandbox",
                None,
            );
            tmp.ping().await.is_ok()
        }
        None => false,
    };

    sqlx::query(
        r#"
        INSERT INTO asaas_credential (escopo, estudio_id, ambiente, api_key_criptografada, nonce_b64,
                                     cadastrado_por_id, ultimo_ping_em, ultimo_ping_ok, ativo, criado_em, atualizado_em)
        VALUES ('estudio', $1, $2, $3, $4, $5, NOW(), $6, TRUE, NOW(), NOW())
        ON CONFLICT (estudio_id) WHERE escopo = 'estudio'
        DO UPDATE SET ambiente = EXCLUDED.ambiente,
                      api_key_criptografada = EXCLUDED.api_key_criptografada,
                      nonce_b64 = EXCLUDED.nonce_b64,
                      cadastrado_por_id = EXCLUDED.cadastrado_por_id,
                      ultimo_ping_em = NOW(),
                      ultimo_ping_ok = EXCLUDED.ultimo_ping_ok,
                      ativo = TRUE,
                      atualizado_em = NOW()
        "#
    )
    .bind(eid)
        .bind(&body.ambiente)
        .bind(&cript)
        .bind(&nonce)
        .bind(user.user_id)
        .bind(ping_ok)
        .execute(&state.pool.inner).await?;

    tracing::info!(
        "[ESTUDIO {}] credencial Asaas salva por user={} ping_ok={}",
        eid,
        user.user_id,
        ping_ok
    );
    services::asaas_credentials::invalidate_estudio(&state.cache, eid).await;
    Ok(Json(serde_json::json!({
        "ping_ok": ping_ok,
        "message": if ping_ok { "Conexão ok" } else { "Token salvo, ping falhou" },
    })))
}

/// DELETE /api/finance/asaas-credential
pub async fn estudio_delete_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<StatusCode> {
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    sqlx::query("DELETE FROM asaas_credential WHERE escopo = 'estudio' AND estudio_id = $1")
        .bind(eid)
        .execute(&state.pool.inner)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct CobrancaMatriculaBody {
    /// "rapida" (link de pagamento — o aluno preenche os dados, ideal p/ anual/à vista),
    /// "avulsa" (cobrança única com dados do aluno) ou "recorrente" (assinatura mensal).
    /// Default: "rapida".
    pub modo: Option<String>,
    /// UNDEFINED (aluno escolhe no checkout) | PIX | BOLETO | CREDIT_CARD. Default UNDEFINED.
    pub billing_type: Option<String>,
    pub due_date: Option<NaiveDate>,
}

/// GET /api/finance/asaas-balance — saldo Asaas do estúdio (tempo real, via API key).
pub async fn asaas_balance(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let (api_key, _amb, sandbox) =
        services::asaas_credentials::lookup_for_estudio(&state.pool.inner, &state.cache, eid)
            .await
            .map_err(crate::errors::ApiError::from)?
            .ok_or_else(|| {
                crate::errors::ApiError::BadRequest("Configure o Asaas do estúdio primeiro.".into())
            })?;
    let client = services::asaas_client::AsaasClient::new(api_key, sandbox, None);
    let bal = client
        .get_balance()
        .await
        .map_err(|e| crate::errors::ApiError::BadRequest(format!("Asaas (saldo): {e}")))?;
    Ok(Json(serde_json::json!({ "balance": bal })))
}

/// GET /api/finance/matriculas/{id}/cobranca/status — consulta se a cobrança da
/// matrícula já foi paga (pull, sem webhook). `id` = matricula_plano_id.
pub async fn cobranca_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(mp_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let row: Option<(i64, Option<String>, bool, Option<String>)> = sqlx::query_as(
        r#"SELECT p.estudio_id, mp.asaas_cobranca_id, mp.asaas_recorrente, mp.asaas_invoice_url
           FROM matricula_plano mp JOIN plano p ON p.id = mp.plano_id
           WHERE mp.id = $1"#,
    )
    .bind(mp_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let (estudio_id, cobranca_id, recorrente, invoice_url) =
        row.ok_or_else(|| crate::errors::ApiError::NotFound("Matrícula não encontrada".into()))?;
    user.require_owns_estudio(&state.pool.inner, estudio_id)
        .await?;

    let Some(cid) = cobranca_id.filter(|c| !c.is_empty()) else {
        return Ok(Json(serde_json::json!({ "tem_cobranca": false })));
    };
    let (api_key, _amb, sandbox) = services::asaas_credentials::lookup_for_estudio(
        &state.pool.inner,
        &state.cache,
        estudio_id,
    )
    .await
    .map_err(crate::errors::ApiError::from)?
    .ok_or_else(|| {
        crate::errors::ApiError::BadRequest("Configure o Asaas do estúdio primeiro.".into())
    })?;
    let client = services::asaas_client::AsaasClient::new(api_key, sandbox, None);
    let status = client
        .consultar_status(&cid, recorrente)
        .await
        .map_err(|e| crate::errors::ApiError::BadRequest(format!("Asaas (status): {e}")))?;
    let pago = matches!(
        status.as_str(),
        "RECEIVED" | "CONFIRMED" | "RECEIVED_IN_CASH"
    );
    Ok(Json(serde_json::json!({
        "tem_cobranca": true,
        "status": status,
        "pago": pago,
        "recorrente": recorrente,
        "invoice_url": invoice_url,
    })))
}

/// Cria (ou reusa) o customer Asaas da matrícula. Usado só nos modos que exigem
/// os dados do aluno (avulsa/recorrente). Guarda o id em `matricula_plano`.
async fn ensure_customer_asaas(
    client: &services::asaas_client::AsaasClient,
    pool: &sqlx::PgPool,
    mp_id: i64,
    existente: &Option<String>,
    nome: &str,
    cpf: &str,
    email: &Option<String>,
) -> ApiResult<String> {
    if let Some(c) = existente.clone().filter(|c| !c.is_empty()) {
        return Ok(c);
    }
    let mut cbody = serde_json::json!({ "name": nome, "cpfCnpj": cpf });
    if let Some(e) = email.as_deref().filter(|e| !e.is_empty()) {
        cbody["email"] = serde_json::json!(e);
    }
    let cid = client
        .create_customer(cbody)
        .await
        .map_err(|e| crate::errors::ApiError::BadRequest(format!("Asaas (cliente): {e}")))?;
    sqlx::query("UPDATE matricula_plano SET asaas_customer_id = $1 WHERE id = $2")
        .bind(&cid)
        .bind(mp_id)
        .execute(pool)
        .await?;
    Ok(cid)
}

/// POST /api/finance/matriculas/{id}/cobranca — cria cobrança Asaas da matrícula
/// usando a credencial DO ESTÚDIO. `id` = matricula_plano_id.
/// Modos: rapida (link, aluno preenche) | avulsa (cobrança c/ dados) | recorrente (assinatura).
pub async fn criar_cobranca_matricula(
    State(state): State<AppState>,
    user: AuthUser,
    Path(mp_id): Path<i64>,
    Json(body): Json<CobrancaMatriculaBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let row: Option<(
        i64,
        String,
        Option<String>,
        Option<String>,
        String,
        rust_decimal::Decimal,
        String,
        i64,
        Option<String>,
        i64,
        String,
    )> = sqlx::query_as(
        r#"SELECT mp.id,
                  TRIM(u.first_name || ' ' || u.last_name) AS aluno_nome,
                  u.cpf_cnpj, u.email,
                  p.nome AS plano_nome, p.valor_total, p.periodicidade,
                  p.estudio_id, mp.asaas_customer_id, u.id, mp.status
           FROM matricula_plano mp
           JOIN usuario u ON u.id = mp.aluno_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE mp.id = $1"#,
    )
    .bind(mp_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let (
        mp_id,
        aluno_nome,
        cpf_cnpj,
        email,
        plano_nome,
        valor,
        periodicidade,
        estudio_id,
        customer_existente,
        aluno_id,
        mp_status,
    ) = row.ok_or_else(|| crate::errors::ApiError::NotFound("Matrícula não encontrada".into()))?;

    if user.is_aluno() {
        if user.user_id != aluno_id {
            return Err(crate::errors::ApiError::Forbidden(
                "Aluno só pode pagar a própria matrícula.".into(),
            ));
        }
        if mp_status != "ativo" {
            return Err(crate::errors::ApiError::BadRequest(
                "Sua matrícula não está ativa. Fale com o estúdio.".into(),
            ));
        }
    } else {
        user.require_owner()?;
        user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    }

    // A cobrança do aluno só existe quando o estúdio escolheu o modo Asaas.
    let billing_mode: Option<String> =
        sqlx::query_scalar("SELECT billing_mode FROM estudio WHERE id = $1")
            .bind(estudio_id)
            .fetch_optional(&state.pool.inner)
            .await?;
    if billing_mode.as_deref() != Some("asaas") {
        return Err(crate::errors::ApiError::BadRequest(
            "O estúdio não está com cobrança Asaas ativa.".into(),
        ));
    }

    // Credencial Asaas do estúdio (obrigatória p/ qualquer cobrança).
    let (api_key, _amb, sandbox) = services::asaas_credentials::lookup_for_estudio(
        &state.pool.inner,
        &state.cache,
        estudio_id,
    )
    .await
    .map_err(crate::errors::ApiError::from)?
    .ok_or_else(|| {
        crate::errors::ApiError::BadRequest(
            "Configure o Asaas do estúdio (Gestão financeira → Asaas) antes de cobrar.".into(),
        )
    })?;
    let client = services::asaas_client::AsaasClient::new(api_key, sandbox, None);

    let modo = body.modo.unwrap_or_else(|| "rapida".into());
    let billing = body.billing_type.unwrap_or_else(|| "UNDEFINED".into());
    let hoje = (Utc::now() - chrono::Duration::hours(3)).date_naive();
    let due = body.due_date.unwrap_or(hoje + chrono::Duration::days(5));
    let valor_f = <rust_decimal::Decimal as rust_decimal::prelude::ToPrimitive>::to_f64(&valor)
        .unwrap_or(0.0);
    let descricao = format!("{} — {}", plano_nome, aluno_nome);

    // "recorrente" exige plano mensal; senão cai pra cobrança rápida.
    let modo = if modo == "recorrente" && periodicidade != "mensal" {
        "rapida".to_string()
    } else {
        modo
    };

    // cpf só é obrigatório em avulsa/recorrente (na rápida quem preenche é o aluno).
    let cpf_trim = cpf_cnpj
        .as_deref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let (cobranca_id, invoice_url, recorrente) = match modo.as_str() {
        "recorrente" => {
            let cpf = cpf_trim.clone().ok_or_else(|| {
                crate::errors::ApiError::BadRequest(
                    "Para assinatura o aluno precisa ter CPF/CNPJ. Use a cobrança rápida (o aluno preenche).".into(),
                )
            })?;
            let customer_id = ensure_customer_asaas(
                &client,
                &state.pool.inner,
                mp_id,
                &customer_existente,
                &aluno_nome,
                &cpf,
                &email,
            )
            .await?;
            let sub = client
                .create_subscription(serde_json::json!({
                    "customer": customer_id,
                    "billingType": billing,
                    "value": valor_f,
                    "nextDueDate": due.to_string(),
                    "cycle": "MONTHLY",
                    "description": descricao,
                }))
                .await
                .map_err(|e| {
                    crate::errors::ApiError::BadRequest(format!("Asaas (assinatura): {e}"))
                })?;
            let inv = client
                .first_subscription_payment(&sub.id)
                .await
                .ok()
                .flatten()
                .map(|p| p.invoice_url)
                .unwrap_or_default();
            (sub.id, inv, true)
        }
        "avulsa" => {
            let cpf = cpf_trim.clone().ok_or_else(|| {
                crate::errors::ApiError::BadRequest(
                    "Para cobrança manual o aluno precisa ter CPF/CNPJ. Use a cobrança rápida (o aluno preenche).".into(),
                )
            })?;
            let customer_id = ensure_customer_asaas(
                &client,
                &state.pool.inner,
                mp_id,
                &customer_existente,
                &aluno_nome,
                &cpf,
                &email,
            )
            .await?;
            let pay = client
                .create_payment(serde_json::json!({
                    "customer": customer_id,
                    "billingType": billing,
                    "value": valor_f,
                    "dueDate": due.to_string(),
                    "description": descricao,
                }))
                .await
                .map_err(|e| {
                    crate::errors::ApiError::BadRequest(format!("Asaas (cobrança): {e}"))
                })?;
            (pay.id, pay.invoice_url, false)
        }
        // "rapida" (default): link de pagamento, o aluno preenche os dados.
        _ => {
            let link = client
                .create_payment_link(serde_json::json!({
                    "name": descricao,
                    "description": descricao,
                    "billingType": billing,
                    "chargeType": "DETACHED",
                    "value": valor_f,
                    "dueDateLimitDays": 10,
                }))
                .await
                .map_err(|e| crate::errors::ApiError::BadRequest(format!("Asaas (link): {e}")))?;
            (link.id, link.url, false)
        }
    };

    sqlx::query(
        "UPDATE matricula_plano SET asaas_cobranca_id = $1, asaas_invoice_url = $2, asaas_recorrente = $3 WHERE id = $4",
    )
    .bind(&cobranca_id)
    .bind(&invoice_url)
    .bind(recorrente)
    .bind(mp_id)
    .execute(&state.pool.inner)
    .await?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "modo": modo,
        "cobranca_id": cobranca_id,
        "invoice_url": invoice_url,
        "recorrente": recorrente,
        "billing_type": billing,
        "valor": valor_f,
    })))
}

// =============================================================================
// CHANGE PLAN + Asaas lookup
// =============================================================================

/// Asaas da PLATAFORMA: usado somente para a assinatura que o estúdio paga
/// para a mova. Nunca usa o token do estúdio, pois o dinheiro é da plataforma.
async fn asaas_for_platform(state: &AppState) -> Option<services::asaas_client::AsaasClient> {
    if let Some((key, _amb, sandbox)) =
        services::asaas_credentials::lookup_for_admin(&state.pool.inner, &state.cache)
            .await
            .ok()
            .flatten()
    {
        return Some(services::asaas_client::AsaasClient::new(key, sandbox, None));
    }
    state.asaas.clone()
}

/// Helper: descobre o AsaasClient a usar pra um estúdio (prioriza token
/// do estúdio, cai pro admin se não tiver).
async fn asaas_for_estudio(
    state: &AppState,
    estudio_id: i64,
) -> Option<services::asaas_client::AsaasClient> {
    if let Some((key, _amb, sandbox)) =
        services::asaas_credentials::lookup_for_estudio(&state.pool.inner, &state.cache, estudio_id)
            .await
            .ok()
            .flatten()
    {
        return Some(services::asaas_client::AsaasClient::new(key, sandbox, None));
    }
    if let Some((key, _amb, sandbox)) =
        services::asaas_credentials::lookup_for_admin(&state.pool.inner, &state.cache)
            .await
            .ok()
            .flatten()
    {
        return Some(services::asaas_client::AsaasClient::new(key, sandbox, None));
    }
    None
}

#[derive(Debug, Deserialize)]
pub struct ChangePlanInput {
    pub plan_id: i64,
    pub valor_mensal: Option<rust_decimal::Decimal>,
}

/// POST /api/admin/subscriptions/{id}/change-plan
/// Troca o plano (e opcionalmente o valor) de uma assinatura existente.
/// Reajuste de plano: cancela a sub no Asaas (se houver) + cria nova.
/// Preserva histórico no banco.
pub async fn change_plan(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<ChangePlanInput>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;

    // 1) Carrega sub atual
    let cur: db::schema::DbSubscription =
        sqlx::query_as("SELECT * FROM subscription WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?
            .ok_or_else(|| {
                crate::errors::ApiError::NotFound(format!("Subscription {} não encontrada", id))
            })?;

    // 2) Carrega novo plano
    let new_plan: db::schema::DbSaasPlan = sqlx::query_as("SELECT * FROM saas_plan WHERE id = $1")
        .bind(body.plan_id)
        .fetch_optional(&state.pool.inner)
        .await?
        .ok_or_else(|| {
            crate::errors::ApiError::NotFound(format!("Plano {} não encontrado", body.plan_id))
        })?;

    let new_valor = body.valor_mensal.unwrap_or(new_plan.valor_mensal);
    // Reaproveita a periodicidade atual se o cliente não mandar nova.
    let new_valor_periodicidade = cur.periodicidade.clone();

    // 3) Cancela sub antiga no Asaas (se houver e tiver credencial)
    if let Some(asaas) = asaas_for_platform(&state).await {
        if let Some(asaas_id) = cur.asaas_subscription_id.as_deref() {
            let _ = asaas.cancel_subscription(asaas_id).await;
        }
    }

    // 4) Cria nova sub no Asaas (se tiver credencial)
    let mut new_asaas_customer = cur.asaas_customer_id.clone();
    let mut new_asaas_sub: Option<String> = None;
    if let Some(asaas) = asaas_for_platform(&state).await {
        // Se não tem customer ainda, cria
        if cur.asaas_customer_id.is_none() {
            let estudio_nome: String = sqlx::query_scalar("SELECT nome FROM estudio WHERE id = $1")
                .bind(cur.estudio_id)
                .fetch_one(&state.pool.inner)
                .await?;
            if let Ok(cid) = asaas
                .create_customer(serde_json::json!({
                    "name": estudio_nome,
                    "externalReference": format!("estudio:{}", cur.estudio_id),
                }))
                .await
            {
                new_asaas_customer = Some(cid);
            }
        }
        // Cria subscription no Asaas
        if new_plan.asaas_product_id.is_some() && new_asaas_customer.is_some() {
            let body_json = serde_json::json!({
                "customer": new_asaas_customer,
                "billingType": "UNDEFINED",
                "value": new_valor,
                "nextDueDate": cur.proxima_cobranca.unwrap_or(chrono::Utc::now().date_naive()),
                "cycle": match new_valor_periodicidade.as_str() {
                    "anual" => "YEARLY",
                    _ => "MONTHLY",
                },
                "description": format!("mova - plano {}", new_plan.nome),
            });
            if let Ok(s) = asaas.create_subscription(body_json).await {
                new_asaas_sub = Some(s.id);
            }
        }
    }

    // 5) Marca QUALQUER sub ativa/trial do estudio como cancelada (não só a do
    // `id` — pode ter sobrado outra trial do grant_trial). A unique
    // subscription_ativa_uniq só permite 1 ativa por estudio.
    sqlx::query(
        "UPDATE subscription SET status = 'cancelada', data_cancelamento = CURRENT_DATE, atualizado_em = NOW()
         WHERE estudio_id = $1 AND status IN ('pendente', 'ativa', 'atrasada', 'trial')"
    )
    .bind(cur.estudio_id)
    .execute(&state.pool.inner).await?;

    let new_sub: db::schema::DbSubscription = sqlx::query_as(
        r#"INSERT INTO subscription
            (estudio_id, plan_id, status, valor_mensal, data_inicio, proxima_cobranca,
             periodicidade, asaas_subscription_id, asaas_customer_id)
           VALUES ($1, $2, 'pendente', $3, CURRENT_DATE, $4, $5, $6, $7) RETURNING *"#,
    )
    .bind(cur.estudio_id)
    .bind(new_plan.id)
    .bind(new_valor)
    .bind(
        cur.proxima_cobranca
            .unwrap_or(chrono::Utc::now().date_naive()),
    )
    .bind(&new_valor_periodicidade)
    .bind(new_asaas_sub)
    .bind(new_asaas_customer)
    .fetch_one(&state.pool.inner)
    .await?;

    tracing::info!(
        "[ADMIN] sub {} → plano {} (estudio {}) por user={}",
        id,
        new_plan.id,
        cur.estudio_id,
        user.user_id
    );
    Ok(Json(serde_json::json!({
        "ok": true,
        "subscription_antiga_id": id,
        "subscription_nova": new_sub,
    })))
}
