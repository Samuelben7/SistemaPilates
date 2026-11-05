//! Salas por estúdio e modo de vínculo opcional/obrigatório.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;

use crate::{errors::ApiError, errors::ApiResult, extractors::AuthUser, state::AppState};

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub estudio_id: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct SalaBody {
    pub estudio_id: Option<i64>,
    pub nome: String,
}

#[derive(Debug, Deserialize)]
pub struct SalaPatch {
    pub nome: Option<String>,
    pub ativo: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct ConfigPatch {
    pub modo: String,
}

async fn studio_for_list(user: &AuthUser, state: &AppState, q: Option<i64>) -> ApiResult<i64> {
    if let Some(eid) = q {
        if user.is_owner() {
            user.require_owns_estudio(&state.pool.inner, eid).await?;
        } else {
            let ok: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE estudio_id=$1 AND instrutora_id=$2)",
            )
            .bind(eid)
            .bind(user.user_id)
            .fetch_one(&state.pool.inner)
            .await
            .unwrap_or(false);
            if !ok {
                return Err(ApiError::Forbidden("Sem acesso a este estúdio".into()));
            }
        }
        return Ok(eid);
    }
    user.estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| ApiError::Forbidden("Usuário sem estúdio associado".into()))
}

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let eid = studio_for_list(&user, &state, q.estudio_id).await?;
    let salas: Vec<db::schema::DbSala> = sqlx::query_as(
        "SELECT * FROM sala WHERE estudio_id=$1 ORDER BY ativo DESC, nome",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(salas)))
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SalaBody>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_owner()?;
    let eid = match body.estudio_id {
        Some(eid) => {
            user.require_owns_estudio(&state.pool.inner, eid).await?;
            eid
        }
        None => user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
            ApiError::Forbidden("Usuário sem estúdio associado".into())
        })?,
    };
    let nome = body.nome.trim();
    if nome.is_empty() {
        return Err(ApiError::BadRequest("Nome da sala é obrigatório".into()));
    }
    let sala: db::schema::DbSala = sqlx::query_as(
        r#"INSERT INTO sala (estudio_id, nome) VALUES ($1, $2)
           RETURNING *"#,
    )
    .bind(eid)
    .bind(nome)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(sala))))
}

async fn load_owned(state: &AppState, user: &AuthUser, id: i64) -> ApiResult<db::schema::DbSala> {
    let sala: Option<db::schema::DbSala> =
        sqlx::query_as("SELECT * FROM sala WHERE id=$1").bind(id).fetch_optional(&state.pool.inner).await?;
    let sala = sala.ok_or_else(|| ApiError::NotFound("Sala não encontrada".into()))?;
    user.require_owns_estudio(&state.pool.inner, sala.estudio_id).await?;
    Ok(sala)
}

pub async fn patch(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<SalaPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let atual = load_owned(&state, &user, id).await?;
    let nome = body.nome.map(|n| n.trim().to_string()).unwrap_or(atual.nome);
    if nome.is_empty() {
        return Err(ApiError::BadRequest("Nome da sala é obrigatório".into()));
    }
    let sala: db::schema::DbSala = sqlx::query_as(
        "UPDATE sala SET nome=$2, ativo=COALESCE($3,ativo) WHERE id=$1 RETURNING *",
    )
    .bind(id)
    .bind(nome)
    .bind(body.ativo)
    .fetch_one(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(sala)))
}

pub async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let sala = load_owned(&state, &user, id).await?;
    sqlx::query("DELETE FROM sala WHERE id=$1").bind(sala.id).execute(&state.pool.inner).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn config_get(
    State(state): State<AppState>,
    user: AuthUser,
    Path(estudio_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    if user.is_owner() {
        user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    } else {
        let ok: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE estudio_id=$1 AND instrutora_id=$2)",
        )
        .bind(estudio_id).bind(user.user_id)
        .fetch_one(&state.pool.inner).await.unwrap_or(false);
        if !ok { return Err(ApiError::Forbidden("Sem acesso a este estúdio".into())); }
    }
    let modo: Option<String> = sqlx::query_scalar("SELECT salas_modo FROM estudio WHERE id=$1")
        .bind(estudio_id).fetch_optional(&state.pool.inner).await?;
    let salas: Vec<db::schema::DbSala> =
        sqlx::query_as("SELECT * FROM sala WHERE estudio_id=$1 AND ativo ORDER BY nome")
            .bind(estudio_id).fetch_all(&state.pool.inner).await?;
    Ok(Json(serde_json::json!({
        "modo": modo.ok_or_else(|| ApiError::NotFound("Estúdio não encontrado".into()))?,
        "salas": salas,
    })))
}

pub async fn config_patch(
    State(state): State<AppState>,
    user: AuthUser,
    Path(estudio_id): Path<i64>,
    Json(body): Json<ConfigPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    if body.modo != "livre" && body.modo != "obrigatorio" {
        return Err(ApiError::BadRequest("modo deve ser livre ou obrigatorio".into()));
    }
    sqlx::query("UPDATE estudio SET salas_modo=$2 WHERE id=$1")
        .bind(estudio_id).bind(&body.modo).execute(&state.pool.inner).await?;
    Ok(Json(serde_json::json!({"modo": body.modo})))
}
