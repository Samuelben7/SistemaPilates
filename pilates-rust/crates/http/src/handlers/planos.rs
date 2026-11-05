//! Handlers de Planos — CRUD com DTOs denormalizados.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use pilates_core::domain::{
    plano::{Plano, PlanoInput},
    status::{Periodicidade, TipoPlano},
};
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{dto::plano_to_dto, errors::ApiResult, state::AppState};
use db::repos::Repository as _;

#[derive(Debug, Deserialize)]
pub struct PlanoListQuery {
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<PlanoListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca todos.
    let eid = match q.estudio.or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let planos = repo.list_by_estudio(eid).await?;

    // denormalizar estudio_nome em cada um
    let mut dtos = Vec::with_capacity(planos.len());
    for p in planos {
        let estudio_nome = estudo_nome_from_id(&state, p.estudio_id).await;
        dtos.push(plano_to_dto(&p, &estudio_nome));
    }
    Ok(Json(serde_json::json!(dtos)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    let plano = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Plano {} não encontrado", id),
    ))?;
    let estudio_nome = estudo_nome_from_id(&state, plano.estudio_id).await;
    Ok(Json(plano_to_dto(&plano, &estudio_nome)))
}

#[derive(Debug, Deserialize)]
pub struct PlanoCreate {
    pub estudio_id: i64,
    pub estudio: Option<i64>,
    pub nome: String,
    pub tipo: String,
    pub periodicidade: String,
    pub vezes_por_semana: Option<i32>,
    pub quantidade_aulas: Option<i32>,
    pub valor_total: Decimal,
    pub duracao_aula_minutos: Option<i32>,
    pub ativo: Option<bool>,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<PlanoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    // Tenancy: só cria plano no próprio estúdio.
    user.require_owns_estudio(&state.pool.inner, body.estudio_id).await?;
    let estudio_id = body.estudio_id;
    let tipo = parse_tipo(&body.tipo)?;
    let periodicidade = parse_periodicidade(&body.periodicidade)?;
    let input = PlanoInput {
        estudio_id,
        nome: body.nome.clone(),
        tipo,
        periodicidade,
        vezes_por_semana: body.vezes_por_semana,
        quantidade_aulas: body.quantidade_aulas,
        valor_total: body.valor_total,
        duracao_aula_minutos: body.duracao_aula_minutos.unwrap_or(60),
        ativo: body.ativo.unwrap_or(true),
    };

    Plano::validate(&input).map_err(crate::errors::ApiError::from)?;

    let valor_por_aula = Plano::calcular_valor_por_aula(&input);
    let agora = chrono::Utc::now();
    let db_p = db::schema::DbPlano {
        id: 0,
        estudio_id,
        nome: body.nome,
        tipo: tipo.as_str().to_string(),
        periodicidade: periodicidade.as_str().to_string(),
        vezes_por_semana: input.vezes_por_semana,
        quantidade_aulas: input.quantidade_aulas,
        valor_total: input.valor_total,
        valor_por_aula,
        duracao_aula_minutos: input.duracao_aula_minutos,
        ativo: input.ativo,
        criado_em: agora,
        atualizado_em: agora,
    };
    let repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    let created = repo.create(&db_p).await?;
    let estudio_nome = estudo_nome_from_id(&state, created.estudio_id).await;
    Ok((StatusCode::CREATED, Json(plano_to_dto(&created, &estudio_nome))))
}

#[derive(Debug, Deserialize)]
pub struct PlanoPatch {
    pub nome: Option<String>,
    pub vezes_por_semana: Option<i32>,
    pub quantidade_aulas: Option<i32>,
    pub valor_total: Option<Decimal>,
    pub duracao_aula_minutos: Option<i32>,
    pub ativo: Option<bool>,
}

pub async fn update(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<PlanoPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Plano {} não encontrado", id),
    ))?;
    // Tenancy: só a dona do estúdio dono do plano pode editar.
    user.require_owns_estudio(&state.pool.inner, atual.estudio_id).await?;

    let tipo = parse_tipo(&atual.tipo)?;
    let periodicidade = parse_periodicidade(&atual.periodicidade)?;
    let input = PlanoInput {
        estudio_id: atual.estudio_id,
        nome: body.nome.unwrap_or(atual.nome),
        tipo,
        periodicidade,
        vezes_por_semana: body.vezes_por_semana.or(atual.vezes_por_semana),
        quantidade_aulas: body.quantidade_aulas.or(atual.quantidade_aulas),
        valor_total: body.valor_total.unwrap_or(atual.valor_total),
        duracao_aula_minutos: body.duracao_aula_minutos.unwrap_or(atual.duracao_aula_minutos),
        ativo: body.ativo.unwrap_or(atual.ativo),
    };
    Plano::validate(&input).map_err(crate::errors::ApiError::from)?;
    let valor_por_aula = Plano::calcular_valor_por_aula(&input);

    let novo = db::schema::DbPlano {
        id: atual.id,
        estudio_id: atual.estudio_id,
        nome: input.nome,
        tipo: tipo.as_str().to_string(),
        periodicidade: periodicidade.as_str().to_string(),
        vezes_por_semana: input.vezes_por_semana,
        quantidade_aulas: input.quantidade_aulas,
        valor_total: input.valor_total,
        valor_por_aula,
        duracao_aula_minutos: input.duracao_aula_minutos,
        ativo: input.ativo,
        criado_em: atual.criado_em,
        atualizado_em: chrono::Utc::now(),
    };
    let updated = repo.update(&novo).await?;
    let estudio_nome = estudo_nome_from_id(&state, updated.estudio_id).await;
    Ok(Json(plano_to_dto(&updated, &estudio_nome)))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    // Tenancy: confere que o plano é do estúdio da dona antes de excluir.
    let plano = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Plano {} não encontrado", id),
    ))?;
    user.require_owns_estudio(&state.pool.inner, plano.estudio_id).await?;
    let count: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM matricula_plano WHERE plano_id = $1 AND status = 'ativo'",
    )
    .bind(id)
    .fetch_one(&state.pool.inner)
    .await?;
    if count.0 > 0 {
        return Err(crate::errors::ApiError::Conflict(format!(
            "Plano {} possui {} matrículas ativas",
            id, count.0
        )));
    }
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn estudo_nome_from_id(state: &AppState, estudio_id: i64) -> String {
    sqlx::query_scalar::<_, String>("SELECT nome FROM estudio WHERE id = $1")
        .bind(estudio_id)
        .fetch_one(&state.pool.inner)
        .await
        .unwrap_or_default()
}

fn parse_tipo(s: &str) -> Result<TipoPlano, crate::errors::ApiError> {
    match s {
        "fixo" => Ok(TipoPlano::Fixo),
        "rotativo" => Ok(TipoPlano::Rotativo),
        _ => Err(crate::errors::ApiError::BadRequest(format!(
            "tipo deve ser 'fixo' ou 'rotativo' (recebido: {})",
            s
        ))),
    }
}

fn parse_periodicidade(s: &str) -> Result<Periodicidade, crate::errors::ApiError> {
    match s {
        "diario" => Ok(Periodicidade::Diario),
        "semanal" => Ok(Periodicidade::Semanal),
        "mensal" => Ok(Periodicidade::Mensal),
        "trimestral" => Ok(Periodicidade::Trimestral),
        "semestral" => Ok(Periodicidade::Semestral),
        "anual" => Ok(Periodicidade::Anual),
        _ => Err(crate::errors::ApiError::BadRequest(format!(
            "periodicidade inválida: {}",
            s
        ))),
    }
}
