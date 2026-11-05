//! Handlers de Pagamentos de Instrutora.

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::{NaiveDate, Utc};
use db::repos::{pagamento_repo::PagamentoRepo, Repository};
use pilates_core::domain::status::StatusPagamento;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

pub async fn list(
    State(state): State<AppState>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let all = repo.list().await?;
    Ok(Json(serde_json::json!(all)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let p = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Pagamento {} não encontrado", id),
    ))?;
    Ok(Json(serde_json::json!(p)))
}

#[derive(Debug, Deserialize)]
pub struct PagamentoCreate {
    pub instrutora_id: i64,
    pub mes: i16,
    pub ano: i32,
    pub observacoes: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<PagamentoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let now = Utc::now();
    let p = db::schema::DbPagamentoInstrutora {
        id: 0,
        instrutora_id: body.instrutora_id,
        mes: body.mes,
        ano: body.ano,
        total_aulas: 0,
        valor_total: Decimal::ZERO,
        status: StatusPagamento::Pendente.as_str().to_string(),
        data_pagamento: None,
        observacoes: body.observacoes,
        criado_em: now,
        atualizado_em: now,
    };
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let created = repo.create(&p).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

#[derive(Debug, Deserialize)]
pub struct PagamentoPatch {
    pub status: Option<String>,
    pub data_pagamento: Option<NaiveDate>,
    pub observacoes: Option<String>,
}

pub async fn patch(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<PagamentoPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Pagamento {} não encontrado", id),
    ))?;
    let novo = db::schema::DbPagamentoInstrutora {
        id: atual.id,
        instrutora_id: atual.instrutora_id,
        mes: atual.mes,
        ano: atual.ano,
        total_aulas: atual.total_aulas,
        valor_total: atual.valor_total,
        status: body.status.unwrap_or(atual.status),
        data_pagamento: body.data_pagamento.or(atual.data_pagamento),
        observacoes: body.observacoes.or(atual.observacoes),
        criado_em: atual.criado_em,
        atualizado_em: Utc::now(),
    };
    let updated = repo.update(&novo).await?;
    Ok(Json(serde_json::json!(updated)))
}

/// POST /pagamentos_instrutoras/{id}/calcular/
pub async fn calcular(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let updated = repo.calcular_total(id).await?;
    Ok(Json(serde_json::json!(updated)))
}

#[derive(Debug, Deserialize)]
pub struct MarcarPagoBody {
    pub data_pagamento: NaiveDate,
}

/// POST /pagamentos_instrutoras/{id}/marcar_como_pago/
pub async fn marcar_como_pago(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<MarcarPagoBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let svc = services::pagamento_service::PagamentoService::new(state.pool.clone());
    svc.marcar_pago(id, body.data_pagamento).await?;
    let repo = PagamentoRepo::new(state.pool.inner.clone());
    let p = repo.find(id).await?.unwrap();
    Ok(Json(serde_json::json!(p)))
}

#[derive(Debug, Deserialize)]
pub struct GerarMesBody {
    pub estudio_id: i64,
    pub mes: i16,
    pub ano: i32,
}

/// POST /pagamentos_instrutoras/gerar_mes/
pub async fn gerar_mes(
    State(state): State<AppState>,
    Json(body): Json<GerarMesBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let svc = services::pagamento_service::PagamentoService::new(state.pool.clone());
    let count = svc
        .gerar_mes(body.estudio_id, body.mes, body.ano)
        .await?;
    Ok(Json(serde_json::json!({"gerados": count})))
}
