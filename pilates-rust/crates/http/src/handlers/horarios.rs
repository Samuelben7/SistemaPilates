//! Handlers de Horários — CRUD + actions (/vagas/, /disponiveis/).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::NaiveTime;
use db::repos::{horario_repo::HorarioRepo, Repository};
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

/// Filtro de tenancy: `?estudio_id=` (ou alias `?estudio=`).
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

/// DTO Django-compatível de um horário (alias `dia` + `horario_str`).
fn horario_to_json(h: &db::schema::DbHorarioDisponivel) -> serde_json::Value {
    serde_json::json!({
        "id": h.id,
        "dia_id": h.dia_id,
        "dia": h.dia_id,
        "inicio": h.inicio,
        "fim": h.fim,
        "horario_str": format!("{} - {}", h.inicio.format("%H:%M"), h.fim.format("%H:%M")),
        "duracao_minutos": h.duracao_minutos,
        "capacidade_por_instrutora": h.capacidade_por_instrutora,
    })
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = match q.id().or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all: Vec<db::schema::DbHorarioDisponivel> = sqlx::query_as(
        "SELECT h.* FROM horario_disponivel h \
         JOIN dia_disponivel d ON d.id = h.dia_id \
         WHERE d.estudio_id = $1 ORDER BY h.inicio",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    let arr: Vec<_> = all.iter().map(horario_to_json).collect();
    Ok(Json(serde_json::json!(arr)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = HorarioRepo::new(state.pool.inner.clone());
    let h = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Horário {} não encontrado", id),
    ))?;
    Ok(Json(horario_to_json(&h)))
}

#[derive(Debug, Deserialize)]
pub struct HorarioCreate {
    pub dia_id: i64,
    pub inicio: String, // HH:MM
    pub fim: String,
    pub duracao_minutos: i32,
    pub capacidade_por_instrutora: i32,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<HorarioCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    // Tenancy: o dia do horário precisa ser do estúdio da dona.
    let eid: Option<i64> = sqlx::query_scalar("SELECT estudio_id FROM dia_disponivel WHERE id = $1")
        .bind(body.dia_id)
        .fetch_optional(&state.pool.inner)
        .await?;
    let eid = eid.ok_or_else(|| crate::errors::ApiError::BadRequest("dia_id inválido".into()))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    let inicio = parse_time(&body.inicio)?;
    let fim = parse_time(&body.fim)?;
    let id = services::agenda_service::AgendaService::create_horario(
        &state.pool,
        body.dia_id,
        inicio,
        fim,
        body.duracao_minutos,
        body.capacidade_por_instrutora,
    )
    .await
    .map_err(|e| match e.to_string().contains("sobrep") {
        true => crate::errors::ApiError::Conflict(e.to_string()),
        false => crate::errors::ApiError::from(e),
    })?;
    let repo = HorarioRepo::new(state.pool.inner.clone());
    let h = repo.find(id).await?.unwrap();
    Ok((StatusCode::CREATED, Json(horario_to_json(&h))))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    // Tenancy: horário pertence a um dia de um estúdio.
    let eid: Option<i64> = sqlx::query_scalar(
        "SELECT d.estudio_id FROM horario_disponivel h JOIN dia_disponivel d ON d.id = h.dia_id WHERE h.id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let eid = eid.ok_or(crate::errors::ApiError::NotFound(format!(
        "Horário {} não encontrado",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    let repo = HorarioRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /horarios_disponiveis/ — alias.
pub async fn horarios_disponiveis(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    disponiveis(State(state), user, Query(q)).await
}

/// GET /horarios/disponiveis/ — apenas ativos.
pub async fn disponiveis(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<EstudioQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = match q.id().or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all: Vec<db::schema::DbHorarioDisponivel> = sqlx::query_as(
        "SELECT h.* FROM horario_disponivel h \
         JOIN dia_disponivel d ON d.id = h.dia_id \
         WHERE d.ativo = TRUE AND d.estudio_id = $1 ORDER BY h.inicio",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    let arr: Vec<_> = all.iter().map(horario_to_json).collect();
    Ok(Json(serde_json::json!(arr)))
}

/// GET /horarios/{id}/vagas/ — calcula vagas por atribuição.
pub async fn vagas(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let h = sqlx::query_as::<_, db::schema::DbHorarioDisponivel>(
        "SELECT * FROM horario_disponivel WHERE id = $1",
    )
    .bind(id)
    .fetch_one(&state.pool.inner)
    .await?;

    let atribuicoes: Vec<(i64, i64,)> = sqlx::query_as(
        "SELECT id, (SELECT COUNT(*) FROM matricula WHERE atribuicao_id = atribuicao_instrutora.id)::bigint FROM atribuicao_instrutora WHERE horario_id = $1",
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await?;
    let result: Vec<_> = atribuicoes
        .into_iter()
        .map(|(aid, vagas_ocupadas)| {
            let vagas_disponiveis = (h.capacidade_por_instrutora as i64 - vagas_ocupadas).max(0);
            serde_json::json!({
                "atribuicao_id": aid,
                "horario_id": id,
                "capacidade": h.capacidade_por_instrutora,
                "vagas_ocupadas": vagas_ocupadas,
                "vagas_disponiveis": vagas_disponiveis,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(result)))
}

fn parse_time(s: &str) -> Result<NaiveTime, crate::errors::ApiError> {
    NaiveTime::parse_from_str(s, "%H:%M:%S")
        .or_else(|_| NaiveTime::parse_from_str(s, "%H:%M"))
        .map_err(|_| crate::errors::ApiError::BadRequest(format!("Hora inválida: {}", s)))
}
