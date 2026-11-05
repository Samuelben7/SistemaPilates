//! Handlers de Dias — CRUD + /dias/disponiveis/

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use db::repos::{dia_repo::DiaRepo, Repository};
use pilates_core::domain::status::DiaSemana;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

/// Filtro de tenancy: `?estudio_id=` (ou alias Django `?estudio=`).
#[derive(Debug, Deserialize)]
pub struct EstudioQuery {
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
}
impl EstudioQuery {
    fn id(&self) -> Option<i64> {
        self.estudio_id.or(self.estudio)
    }
}

/// Nome do dia pelo índice (convenção do app: 0=Segunda … 6=Domingo).
pub(crate) fn dia_nome(dia_semana: i16) -> &'static str {
    match dia_semana {
        0 => "Segunda-feira",
        1 => "Terça-feira",
        2 => "Quarta-feira",
        3 => "Quinta-feira",
        4 => "Sexta-feira",
        5 => "Sábado",
        6 => "Domingo",
        _ => "",
    }
}

/// DTO Django-compatível de um dia (inclui `dia_nome` + alias `estudio`).
fn dia_to_json(d: &db::schema::DbDiaDisponivel) -> serde_json::Value {
    serde_json::json!({
        "id": d.id,
        "estudio_id": d.estudio_id,
        "estudio": d.estudio_id,
        "dia_semana": d.dia_semana,
        "dia_nome": dia_nome(d.dia_semana),
        "ativo": d.ativo,
    })
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // Escopo obrigatório: query OU estúdio do usuário. NUNCA retorna de todos.
    let eid = match q.id().or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all: Vec<db::schema::DbDiaDisponivel> =
        sqlx::query_as("SELECT * FROM dia_disponivel WHERE estudio_id = $1 ORDER BY dia_semana")
            .bind(eid)
            .fetch_all(&state.pool.inner)
            .await?;
    let arr: Vec<_> = all.iter().map(dia_to_json).collect();
    Ok(Json(serde_json::json!(arr)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = DiaRepo::new(state.pool.inner.clone());
    let d = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Dia {} não encontrado", id),
    ))?;
    Ok(Json(serde_json::json!(d)))
}

#[derive(Debug, Deserialize)]
pub struct DiaCreate {
    pub estudio_id: i64,
    pub dia_semana: i16, // 0..6
    pub ativo: Option<bool>,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<DiaCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    // Tenancy: só cria dia no próprio estúdio.
    user.require_owns_estudio(&state.pool.inner, body.estudio_id).await?;
    if body.dia_semana < 0 || body.dia_semana > 6 {
        return Err(crate::errors::ApiError::BadRequest(
            "dia_semana deve ser 0..6".into(),
        ));
    }
    let d = db::schema::DbDiaDisponivel {
        id: 0,
        estudio_id: body.estudio_id,
        dia_semana: body.dia_semana,
        ativo: body.ativo.unwrap_or(true),
    };
    let repo = DiaRepo::new(state.pool.inner.clone());
    let created = repo.create(&d).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

#[derive(Debug, Deserialize)]
pub struct DiaPatch {
    pub dia_semana: Option<i16>,
    pub ativo: Option<bool>,
}

/// PATCH /dias/{id} — atualização parcial (ex.: toggle `ativo`).
pub async fn patch(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<DiaPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy: o dia precisa ser do estúdio da dona.
    let dono: Option<i64> =
        sqlx::query_scalar("SELECT estudio_id FROM dia_disponivel WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?;
    let eid = dono.ok_or(crate::errors::ApiError::NotFound(format!(
        "Dia {} não encontrado",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;

    let updated: db::schema::DbDiaDisponivel = sqlx::query_as(
        r#"UPDATE dia_disponivel
           SET dia_semana = COALESCE($2, dia_semana),
               ativo = COALESCE($3, ativo)
           WHERE id = $1
           RETURNING *"#,
    )
    .bind(id)
    .bind(body.dia_semana)
    .bind(body.ativo)
    .fetch_optional(&state.pool.inner)
    .await?
    .ok_or(crate::errors::ApiError::NotFound(format!(
        "Dia {} não encontrado",
        id
    )))?;
    Ok(Json(serde_json::json!(updated)))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let dono: Option<i64> =
        sqlx::query_scalar("SELECT estudio_id FROM dia_disponivel WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?;
    let eid = dono.ok_or(crate::errors::ApiError::NotFound(format!(
        "Dia {} não encontrado",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    let repo = DiaRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /dias_disponiveis/ — alias legado.
pub async fn dias_disponiveis(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    list(State(state), user, Query(q)).await
}

/// GET /dias/disponiveis/ — apenas ativos, sempre escopado ao estúdio.
pub async fn disponiveis(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = match q.id().or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all: Vec<db::schema::DbDiaDisponivel> = sqlx::query_as(
        "SELECT * FROM dia_disponivel WHERE ativo = TRUE AND estudio_id = $1 ORDER BY dia_semana",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    let arr: Vec<_> = all.iter().map(dia_to_json).collect();
    Ok(Json(serde_json::json!(arr)))
}

#[allow(dead_code)]
fn _force_dia_semana_used() {
    let _ = DiaSemana::SEGUNDA;
}
