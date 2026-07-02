//! Handlers de MatriculaPlano — CRUD + ativas + renovar.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::NaiveDate;
use db::repos::{Repository, matricula_plano_repo::MatriculaPlanoRepo};
use pilates_core::domain::status::StatusMatricula;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct MatriculaListQuery {
    pub aluno: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    Query(q): Query<MatriculaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    let mps = if let Some(aluno) = q.aluno {
        repo.list_by_aluno(aluno).await?
    } else if let Some(est) = q.estudio {
        repo.list_by_estudio(est).await?
    } else {
        repo.list().await?
    };
    Ok(Json(serde_json::json!(mps)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    let mp = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!("MatrículaPlano {} não encontrada", id)))?;
    Ok(Json(serde_json::json!(mp)))
}

#[derive(Debug, Deserialize)]
pub struct MatriculaPlanoCreate {
    pub aluno: i64,
    pub plano: i64,
    pub data_inicio: NaiveDate,
    pub valor_pago: Decimal,
    pub status: Option<String>,
    pub observacoes: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<MatriculaPlanoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let plano_id = body.plano;
    // Buscar plano para calcular data_fim e aulas_restantes
    let plano_repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    let plano = plano_repo
        .find(plano_id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!("Plano {} não encontrado", plano_id)))?;

    let tipo = pilates_core::domain::status::TipoPlano::from_str(&plano.tipo)
        .ok_or_else(|| crate::errors::ApiError::Internal("tipo plano inválido".into()))?;
    let periodicidade = pilates_core::domain::status::Periodicidade::from_str(&plano.periodicidade)
        .ok_or_else(|| crate::errors::ApiError::Internal("periodicidade inválida".into()))?;
    let input = pilates_core::domain::plano::PlanoInput {
        estudio_id: plano.estudio_id,
        nome: plano.nome.clone(),
        tipo,
        periodicidade,
        vezes_por_semana: plano.vezes_por_semana,
        quantidade_aulas: plano.quantidade_aulas,
        valor_total: plano.valor_total,
        duracao_aula_minutos: plano.duracao_aula_minutos,
        ativo: plano.ativo,
    };
    let data_fim = pilates_core::domain::plano::Plano::calcular_data_fim(&input, body.data_inicio);
    let aulas_restantes: Option<i32> = if tipo == pilates_core::domain::status::TipoPlano::Rotativo {
        plano.quantidade_aulas
    } else {
        None
    };

    let agora = chrono::Utc::now();
    let status = body
        .status
        .as_deref()
        .and_then(StatusMatricula::from_str)
        .unwrap_or(StatusMatricula::Ativo);
    let m = db::schema::DbMatriculaPlano {
        id: 0,
        aluno_id: body.aluno,
        plano_id,
        data_inicio: body.data_inicio,
        data_fim,
        valor_pago: body.valor_pago,
        status: status.as_str().to_string(),
        aulas_restantes,
        observacoes: body.observacoes,
        criado_em: agora,
        atualizado_em: agora,
    };
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    let created = repo.create(&m).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

#[derive(Debug, Deserialize)]
pub struct MatriculaPlanoPatch {
    pub status: Option<String>,
    pub observacoes: Option<String>,
}

pub async fn patch(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<MatriculaPlanoPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("MatrículaPlano {} não encontrada", id),
    ))?;
    let novo = db::schema::DbMatriculaPlano {
        id: atual.id,
        aluno_id: atual.aluno_id,
        plano_id: atual.plano_id,
        data_inicio: atual.data_inicio,
        data_fim: atual.data_fim,
        valor_pago: atual.valor_pago,
        status: body
            .status
            .as_deref()
            .and_then(StatusMatricula::from_str)
            .map(|s| s.as_str().to_string())
            .unwrap_or(atual.status),
        aulas_restantes: atual.aulas_restantes,
        observacoes: body.observacoes.or(atual.observacoes),
        criado_em: atual.criado_em,
        atualizado_em: chrono::Utc::now(),
    };
    let updated = repo.update(&novo).await?;
    Ok(Json(serde_json::json!(updated)))
}

pub async fn delete(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/matriculas_plano/ativas/ — apenas matrículas ativas vigentes
pub async fn ativas(
    State(state): State<AppState>,
    Query(q): Query<MatriculaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = MatriculaPlanoRepo::new(state.pool.inner.clone());
    let mps = if let Some(aluno) = q.aluno {
        repo.list_ativas_by_aluno(aluno).await?
    } else {
        return Err(crate::errors::ApiError::BadRequest(
            "aluno query param obrigatório".into(),
        ));
    };
    Ok(Json(serde_json::json!(mps)))
}

#[derive(Debug, Deserialize)]
pub struct RenovarBody {
    pub valor_pago: Decimal,
    pub data_inicio: Option<NaiveDate>,
}

/// POST /api/matriculas_plano/{id}/renovar/ — cria nova matrícula, finaliza antiga
pub async fn renovar(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<RenovarBody>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let mut tx = state.pool.inner.begin().await?;
    let antiga = sqlx::query_as::<_, db::schema::DbMatriculaPlano>(
        "SELECT * FROM matricula_plano WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(crate::errors::ApiError::NotFound(format!(
        "MatrículaPlano {} não encontrada",
        id
    )))?;

    // Finaliza antiga
    sqlx::query(
        "UPDATE matricula_plano SET status='finalizado', atualizado_em=NOW() WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;

    let data_inicio = body.data_inicio.unwrap_or(antiga.data_inicio);
    let agora = chrono::Utc::now();
    let nova = db::schema::DbMatriculaPlano {
        id: 0,
        aluno_id: antiga.aluno_id,
        plano_id: antiga.plano_id,
        data_inicio,
        data_fim: antiga.data_fim,
        valor_pago: body.valor_pago,
        status: StatusMatricula::Ativo.as_str().to_string(),
        aulas_restantes: antiga.aulas_restantes,
        observacoes: antiga.observacoes,
        criado_em: agora,
        atualizado_em: agora,
    };
    let created: db::schema::DbMatriculaPlano = sqlx::query_as(
        r#"INSERT INTO matricula_plano
             (aluno_id, plano_id, data_inicio, data_fim, valor_pago, status,
              aulas_restantes, observacoes, criado_em, atualizado_em)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *"#,
    )
    .bind(nova.aluno_id)
    .bind(nova.plano_id)
    .bind(nova.data_inicio)
    .bind(nova.data_fim)
    .bind(nova.valor_pago)
    .bind(&nova.status)
    .bind(nova.aulas_restantes)
    .bind(&nova.observacoes)
    .bind(nova.criado_em)
    .bind(nova.atualizado_em)
    .fetch_one(&mut *tx)
    .await?;

    // Copiar matriculas de horário vinculadas (mesmo plano)
    sqlx::query(
        r#"INSERT INTO matricula (aluno_id, atribuicao_id, matricula_plano_id, criada_em)
           SELECT aluno_id, atribuicao_id, $1, NOW()
           FROM matricula WHERE matricula_plano_id = $2"#,
    )
    .bind(created.id)
    .bind(id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}
