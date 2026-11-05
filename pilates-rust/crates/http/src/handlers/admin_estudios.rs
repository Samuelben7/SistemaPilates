//! Endpoints ADMIN: gestão dos estúdios (clientes do SaaS).
//!
//! Lista enriquecida com subscription + métricas (#alunos, #instrutoras).
//! Ações: ativar/desativar estúdio, dar trial (N dias grátis).

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::json;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

/// GET /api/admin/estudios — lista TODOS os estúdios (ativos + suspensos)
/// com a subscription atual + métricas básicas. Visão do admin.
///
/// Retorna:
/// ```json
/// [
///   {
///     "id": 2,
///     "nome": "...",
///     "ativo": true,
///     "owner_email": "pris.sampaioviana@gmail.com",
///     "owner_first_name": "Priscila",
///     "alunos_count": 2,
///     "instrutoras_count": 2,
///     "subscription": { ... } | null,
///     "mrr": "99.00",        // valor_mensal se ativa, 0 caso contrário
///   }, ...
/// ]
/// ```
pub async fn list_estudios(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;

    // 1 query só: estudios + owner + counts + subscription atual
    // (LEFT JOIN na subscription ATIVA/pendente mais recente).
    let rows: Vec<(
        i64,            // 0  id
        String,         // 1  nome
        bool,           // 2  ativo
        Option<NaiveDate>, // 3 criado_em
        Option<String>, // 4  owner_email
        Option<String>, // 5  owner_first_name
        Option<NaiveDate>, // 6  data_inicio (sub)
        Option<NaiveDate>, // 7  proxima_cobranca
        Option<NaiveDate>, // 8  data_cancelamento
        Option<String>, // 9  sub status
        Option<i64>,    // 10 sub id
        Option<rust_decimal::Decimal>, // 11 sub valor_mensal
        Option<i64>,    // 12 plan_id
        Option<String>, // 13 plan_nome
        i64,            // 14 alunos
        i64,            // 15 instrutoras
    )> = sqlx::query_as(
        r#"
        SELECT
            e.id, e.nome, e.ativo, e.criado_em::date,
            u.email, u.first_name,
            s.data_inicio, s.proxima_cobranca, s.data_cancelamento,
            s.status, s.id, s.valor_mensal, s.plan_id,
            sp.nome,
            (SELECT COUNT(*) FROM usuario u2 WHERE u2.estudio_id = e.id AND u2.tipo = 'aluno' AND u2.is_active = TRUE),
            (SELECT COUNT(*) FROM estudio_instrutora ei WHERE ei.estudio_id = e.id)
        FROM estudio e
        JOIN usuario u ON u.id = e.owner_id
        LEFT JOIN LATERAL (
            SELECT * FROM subscription s2
            WHERE s2.estudio_id = e.id
              AND s2.status IN ('pendente', 'ativa', 'atrasada', 'trial')
            ORDER BY s2.criado_em DESC LIMIT 1
        ) s ON TRUE
        LEFT JOIN saas_plan sp ON sp.id = s.plan_id
        ORDER BY e.criado_em DESC
        "#,
    )
    .fetch_all(&state.pool.inner).await?;

    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, nome, ativo, criado_em, owner_email, owner_first_name, data_inicio,
                proxima_cobranca, data_cancelamento, sub_status, sub_id, valor_mensal,
                plan_id, plan_nome, alunos, instrutoras)| {
            let mrr = if ativo && sub_status.as_deref() == Some("ativa") {
                valor_mensal.unwrap_or(rust_decimal::Decimal::ZERO)
            } else {
                rust_decimal::Decimal::ZERO
            };
            json!({
                "id": id,
                "nome": nome,
                "ativo": ativo,
                "criado_em": criado_em.map(|d| d.to_string()),
                "owner_email": owner_email,
                "owner_first_name": owner_first_name,
                "alunos_count": alunos,
                "instrutoras_count": instrutoras,
                "subscription": match sub_id {
                    None => json!(null),
                    Some(sid) => json!({
                        "id": sid,
                        "status": sub_status,
                        "valor_mensal": valor_mensal,
                        "plan_id": plan_id,
                        "plan_nome": plan_nome,
                        "data_inicio": data_inicio.map(|d| d.to_string()),
                        "proxima_cobranca": proxima_cobranca.map(|d| d.to_string()),
                        "data_cancelamento": data_cancelamento.map(|d| d.to_string()),
                    }),
                },
                "mrr": mrr,
            })
        })
        .collect();
    Ok(Json(json!(list)))
}

/// PATCH /api/admin/estudios/{id} — ativar/desativar estúdio
/// Body: { "ativo": true | false }
pub async fn toggle_ativo(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<ToggleAtivoBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;
    let e: db::schema::DbEstudio = sqlx::query_as(
        "UPDATE estudio SET ativo = $2 WHERE id = $1 RETURNING *"
    )
    .bind(id)
    .bind(body.ativo)
    .fetch_one(&state.pool.inner).await?;
    // Reativar pelo admin também libera o cadastro do owner, que pode estar
    // pendente de confirmação de email.
    if body.ativo {
        sqlx::query(
            r#"UPDATE usuario SET is_active = TRUE, activation_token = NULL, activation_expires = NULL
               WHERE id = $1"#,
        )
        .bind(e.owner_id)
        .execute(&state.pool.inner)
        .await?;
    }
    tracing::info!("[ADMIN] estudio {} ativo={} por user={}", id, body.ativo, user.user_id);
    Ok(Json(json!(e)))
}

#[derive(Debug, Deserialize)]
pub struct ToggleAtivoBody {
    pub ativo: bool,
}

/// POST /api/admin/estudios/{id}/trial — dá N dias grátis de trial.
/// Cria (ou reseta) a subscription com status 'trial' e data_fim
/// extendida. Usado pra converter prospecção em cliente.
pub async fn grant_trial(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<TrialBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;

    // Pega o plano "trial" — se não existir, cria na hora com valor 0.
    let plan_id: i64 = sqlx::query_scalar(
        "SELECT id FROM saas_plan WHERE nome = 'Trial' LIMIT 1"
    )
    .fetch_optional(&state.pool.inner).await?
    .map(|id: i64| id)
    .unwrap_or(0);
    let plan_id: i64 = if plan_id == 0 {
        sqlx::query_scalar(
            r#"INSERT INTO saas_plan (nome, descricao, valor_mensal, limite_alunos, limite_estudios, ativo)
               VALUES ('Trial', 'Período de teste gratuito', 0, NULL, 1, TRUE)
               RETURNING id"#,
        )
        .fetch_one(&state.pool.inner).await?
    } else {
        plan_id
    };

    // Marca subscription antiga como cancelada (se existir)
    sqlx::query(
        "UPDATE subscription SET status = 'cancelada', data_cancelamento = CURRENT_DATE
         WHERE estudio_id = $1 AND status IN ('pendente', 'ativa', 'atrasada', 'trial')"
    )
    .bind(id)
    .execute(&state.pool.inner).await?;

    // Cria nova subscription trial
    let hoje = chrono::Utc::now().date_naive();
    let fim = hoje + chrono::Duration::days(body.dias as i64);
    let sub: db::schema::DbSubscription = sqlx::query_as(
        r#"INSERT INTO subscription
            (estudio_id, plan_id, status, valor_mensal, data_inicio, proxima_cobranca, asaas_subscription_id, asaas_customer_id)
           VALUES ($1, $2, 'trial', 0, $3, $4, NULL, NULL) RETURNING *"#,
    )
    .bind(id)
    .bind(plan_id)
    .bind(hoje)
    .bind(fim)
    .fetch_one(&state.pool.inner).await?;

    tracing::info!("[ADMIN] trial {}d concedido ao estudio {} por user={}", body.dias, id, user.user_id);
    Ok(Json(json!(sub)))
}

#[derive(Debug, Deserialize)]
pub struct TrialBody {
    pub dias: i32,
}

/// GET /api/admin/estudios/{id} — detalhe de 1 estúdio (métricas + subscription + ultimas receitas)
pub async fn estudio_detail(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_admin()?;

    let e: db::schema::DbEstudio = sqlx::query_as("SELECT * FROM estudio WHERE id = $1")
        .bind(id)
        .fetch_one(&state.pool.inner).await?;
    let owner: (String, String) = sqlx::query_as(
        "SELECT email, first_name FROM usuario WHERE id = $1"
    )
    .bind(e.owner_id)
    .fetch_one(&state.pool.inner).await?;
    let counts: (i64, i64) = sqlx::query_as(
        r#"SELECT
            (SELECT COUNT(*) FROM usuario u2 WHERE u2.estudio_id = $1 AND u2.tipo = 'aluno' AND u2.is_active = TRUE),
            (SELECT COUNT(*) FROM estudio_instrutora ei WHERE ei.estudio_id = $1)"#
    )
    .bind(id)
    .fetch_one(&state.pool.inner).await?;
    let subs: Vec<db::schema::DbSubscription> = sqlx::query_as(
        "SELECT * FROM subscription WHERE estudio_id = $1 ORDER BY criado_em DESC"
    )
    .bind(id)
    .fetch_all(&state.pool.inner).await?;
    let revenues: Vec<db::schema::DbSaasRevenue> = sqlx::query_as(
        "SELECT * FROM saas_revenue WHERE estudio_id = $1 ORDER BY data_pagamento DESC LIMIT 12"
    )
    .bind(id)
    .fetch_all(&state.pool.inner).await?;
    Ok(Json(json!({
        "estudio": e,
        "owner_email": owner.0,
        "owner_first_name": owner.1,
        "alunos_count": counts.0,
        "instrutoras_count": counts.1,
        "subscriptions": subs,
        "revenues": revenues,
    })))
}
