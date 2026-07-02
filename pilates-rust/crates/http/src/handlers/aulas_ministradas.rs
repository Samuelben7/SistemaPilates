//! Handlers de Aulas Ministradas — CRUD + actions custom (registrar, atualizar_status, etc).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{NaiveDate, NaiveTime};
use db::repos::Repository;
use pilates_core::domain::status::StatusAula;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct AulaListQuery {
    pub mes: Option<i16>,
    pub ano: Option<i32>,
    pub instrutora: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    Query(q): Query<AulaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let aulas = if let (Some(mes), Some(ano), Some(inst)) = (q.mes, q.ano, q.instrutora) {
        repo.list_by_instrutora_mes(inst, mes, ano).await?
    } else {
        repo.list().await?
    };
    Ok(Json(serde_json::json!(aulas)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let aula = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!("Aula {} não encontrada", id)))?;
    Ok(Json(serde_json::json!(aula)))
}

#[derive(Debug, Deserialize)]
pub struct RegistrarAulaBody {
    pub matricula_plano: i64,
    pub atribuicao: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    pub status: String,
    pub observacoes: Option<String>,
    /// Opcional — apenas para instrutora. Default: 0 (instrutor da aula = 0 não permitido).
    pub instrutora_id: Option<i64>,
}

/// POST /api/aulas_ministradas/registrar_aula/
pub async fn registrar(
    State(state): State<AppState>,
    Json(body): Json<RegistrarAulaBody>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let status = StatusAula::from_str(&body.status)
        .ok_or_else(|| crate::errors::ApiError::BadRequest(format!("status inválido: {}", body.status)))?;
    let instrutora_id = body.instrutora_id.ok_or_else(|| {
        crate::errors::ApiError::BadRequest("instrutora_id é obrigatório".into())
    })?;

    let input = services::aula_service::RegistrarAulaInput {
        matricula_plano_id: body.matricula_plano,
        instrutora_id,
        atribuicao_id: body.atribuicao,
        data_aula: body.data_aula,
        horario_inicio: body.horario_inicio,
        horario_fim: body.horario_fim,
        status,
        observacoes: body.observacoes,
    };
    let id = services::aula_service::AulaService::registrar(&state.pool.inner, input).await?;
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let aula = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound("aula não encontrada".into()))?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(aula))))
}

#[derive(Debug, Deserialize)]
pub struct AtualizarStatusBody {
    pub status: String,
}

/// POST /api/aulas_ministradas/{id}/atualizar_status/
pub async fn atualizar_status(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<AtualizarStatusBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let status = StatusAula::from_str(&body.status)
        .ok_or_else(|| crate::errors::ApiError::BadRequest(format!("status inválido: {}", body.status)))?;
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let atual = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!("Aula {} não encontrada", id)))?;
    let input = services::aula_service::RegistrarAulaInput {
        matricula_plano_id: atual.matricula_plano_id,
        instrutora_id: atual.instrutora_id,
        atribuicao_id: atual.atribuicao_id,
        data_aula: atual.data_aula,
        horario_inicio: atual.horario_inicio,
        horario_fim: atual.horario_fim,
        status,
        observacoes: atual.observacoes.clone(),
    };
    let _ = services::aula_service::AulaService::registrar(&state.pool.inner, input).await?;
    let novo = repo.find(id).await?.unwrap();
    Ok(Json(serde_json::json!(novo)))
}

#[derive(Debug, Deserialize)]
pub struct RecalcularValoresBody {
    pub estudio_id: Option<i64>,
}

/// POST /api/aulas_ministradas/recalcular_valores/
/// Apenas estudio.
pub async fn recalcular_valores(
    State(state): State<AppState>,
    Json(body): Json<RecalcularValoresBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let estudio_id = body.estudio_id.unwrap_or(0);
    let count =
        services::aula_service::AulaService::recalcular_valores_estudio(&state.pool.inner, estudio_id)
            .await?;
    Ok(Json(serde_json::json!({"atualizadas": count})))
}
