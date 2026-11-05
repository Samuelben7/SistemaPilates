//! Handlers de Contratos + Vigentes.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{NaiveDate, Utc};
use db::repos::{contrato_repo::ContratoRepo, Repository};
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

/// Filtro de tenancy: `?estudio_id=` (ou `?estudio=`).
#[derive(Debug, Deserialize)]
pub struct ContratoListQuery {
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
    pub instrutora_id: Option<i64>,
    pub instrutora: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<ContratoListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca de todos.
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let inst = q.instrutora_id.or(q.instrutora);
    let all = sqlx::query_as::<_, db::schema::DbContratoInstrutora>(
        r#"SELECT * FROM contrato_instrutora
           WHERE estudio_id = $1
             AND ($2::BIGINT IS NULL OR instrutora_id = $2)
           ORDER BY data_inicio DESC"#,
    )
    .bind(eid)
    .bind(inst)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(all)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = ContratoRepo::new(state.pool.inner.clone());
    let c = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Contrato {} não encontrado", id),
    ))?;
    Ok(Json(serde_json::json!(c)))
}

#[derive(Debug, Deserialize)]
pub struct ContratoCreate {
    // estudio_id opcional (inferido se ausente); aceita `instrutora` (Django).
    pub estudio_id: Option<i64>,
    #[serde(alias = "instrutora")]
    pub instrutora_id: i64,
    pub percentual_pagamento: Decimal,
    pub percentual_totalpass: Option<Decimal>,
    pub data_inicio: NaiveDate,
    pub data_fim: Option<NaiveDate>,
    pub observacoes: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<ContratoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let now = Utc::now();
    // Tenancy: estúdio do body (validado) OU o estúdio da própria dona (sem fallback global).
    let estudio_id = match body.estudio_id {
        Some(e) => {
            user.require_owns_estudio(&state.pool.inner, e).await?;
            e
        }
        None => sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
            .bind(user.user_id)
            .fetch_optional(&state.pool.inner)
            .await?
            .ok_or(crate::errors::ApiError::BadRequest(
                "Estúdio da dona não encontrado".into(),
            ))?,
    };
    // A instrutora precisa estar vinculada a esse estúdio.
    let vinc: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
    )
    .bind(body.instrutora_id)
    .bind(estudio_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(false);
    if !vinc {
        return Err(crate::errors::ApiError::BadRequest(
            "Essa instrutora não pertence ao seu estúdio".into(),
        ));
    }
    let c = db::schema::DbContratoInstrutora {
        id: 0,
        estudio_id,
        instrutora_id: body.instrutora_id,
        percentual_pagamento: body.percentual_pagamento,
        percentual_totalpass: body.percentual_totalpass.unwrap_or_default(),
        data_inicio: body.data_inicio,
        data_fim: body.data_fim,
        ativo: true,
        observacoes: body.observacoes,
        criado_em: now,
        atualizado_em: now,
    };
    let repo = ContratoRepo::new(state.pool.inner.clone());
    let created = repo.create(&c).await?;
    // Recalcula as aulas já registradas do estúdio: aulas finalizadas ANTES
    // deste contrato existir ficaram com valor_instrutora=0; agora passam a
    // valer o percentual recém-definido.
    let _ = services::aula_service::AulaService::recalcular_valores_estudio(
        &state.pool.inner,
        estudio_id,
    )
    .await;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

#[derive(Debug, Deserialize)]
pub struct ContratoPatch {
    pub percentual_pagamento: Option<Decimal>,
    pub percentual_totalpass: Option<Decimal>,
    pub data_inicio: Option<NaiveDate>,
    pub data_fim: Option<NaiveDate>,
    pub ativo: Option<bool>,
    pub observacoes: Option<String>,
}

pub async fn patch(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<ContratoPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy: contrato precisa ser do estúdio da dona.
    let eid: Option<i64> =
        sqlx::query_scalar("SELECT estudio_id FROM contrato_instrutora WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?;
    let eid = eid.ok_or(crate::errors::ApiError::NotFound(format!(
        "Contrato {} não encontrado",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    let repo = ContratoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Contrato {} não encontrado", id),
    ))?;
    let novo = db::schema::DbContratoInstrutora {
        id: atual.id,
        estudio_id: atual.estudio_id,
        instrutora_id: atual.instrutora_id,
        percentual_pagamento: body.percentual_pagamento.unwrap_or(atual.percentual_pagamento),
        percentual_totalpass: body
            .percentual_totalpass
            .unwrap_or(atual.percentual_totalpass),
        data_inicio: body.data_inicio.unwrap_or(atual.data_inicio),
        data_fim: body.data_fim.or(atual.data_fim),
        ativo: body.ativo.unwrap_or(atual.ativo),
        observacoes: body.observacoes.or(atual.observacoes),
        criado_em: atual.criado_em,
        atualizado_em: Utc::now(),
    };
    let updated = repo.update(&novo).await?;
    // Percentual/vigência mudaram → revalorar as aulas do estúdio.
    let _ = services::aula_service::AulaService::recalcular_valores_estudio(
        &state.pool.inner,
        eid,
    )
    .await;
    Ok(Json(serde_json::json!(updated)))
}

/// GET /contratos_instrutoras/vigentes/ — apenas contratos ativos hoje (por estúdio).
pub async fn vigentes(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<ContratoListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let inst = q.instrutora_id.or(q.instrutora);
    let all = sqlx::query_as::<_, db::schema::DbContratoInstrutora>(
        r#"SELECT * FROM contrato_instrutora
           WHERE ativo = TRUE
             AND data_inicio <= CURRENT_DATE
             AND (data_fim IS NULL OR data_fim >= CURRENT_DATE)
             AND estudio_id = $1
             AND ($2::BIGINT IS NULL OR instrutora_id = $2)
           ORDER BY data_inicio DESC"#,
    )
    .bind(eid)
    .bind(inst)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(all)))
}
