//! Handlers de Matrículas (vinculação aluno ↔ horário).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::Utc;
use db::repos::{Repository, matricula_repo::MatriculaRepo};
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct MatriculaListQuery {
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<MatriculaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca de todos.
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    // Enriquece com `instrutora_id` e `horario_id` da `atribuicao_instrutora`.
    // Sem isso, o front não consegue contar horários/instrutoras por aluno.
    // Usamos sqlx::query direto (não FromRow) e devolvemos JSON cru pra incluir
    // os campos novos sem precisar de uma struct nova.
    let rows: Vec<(
        i64,
        i64,
        i64,
        Option<i64>,
        Option<i64>,
        Option<i64>,
    )> = sqlx::query_as(
        r#"SELECT m.id, m.aluno_id, m.atribuicao_id, m.matricula_plano_id,
                  ai.instrutora_id,
                  ai.horario_id
           FROM matricula m
           JOIN usuario u ON u.id = m.aluno_id
           LEFT JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
           WHERE u.estudio_id = $1
           ORDER BY m.id DESC"#,
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    let list: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(id, aluno_id, atribuicao_id, matricula_plano_id, instrutora_id, horario_id)| {
            serde_json::json!({
                "id": id,
                "aluno_id": aluno_id,
                "atribuicao_id": atribuicao_id,
                "matricula_plano_id": matricula_plano_id,
                "instrutora_id": instrutora_id,
                "horario_id": horario_id,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

#[derive(Debug, Deserialize)]
pub struct MatriculaCreate {
    // Aceita nomes Rust (`*_id`) e Django (`aluno`/`atribuicao`/`matricula_plano`).
    #[serde(alias = "aluno")]
    pub aluno_id: i64,
    #[serde(alias = "atribuicao")]
    pub atribuicao_id: i64,
    #[serde(alias = "matricula_plano")]
    pub matricula_plano_id: Option<i64>,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<MatriculaCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let pool = &state.pool.inner;

    // Estúdio da atribuição (instrutora → horário → dia → estúdio).
    let est_atrib: Option<i64> = sqlx::query_scalar(
        "SELECT d.estudio_id FROM atribuicao_instrutora ai \
         JOIN horario_disponivel h ON h.id = ai.horario_id \
         JOIN dia_disponivel d ON d.id = h.dia_id WHERE ai.id = $1",
    )
    .bind(body.atribuicao_id)
    .fetch_optional(pool)
    .await?;
    let est_atrib = est_atrib
        .ok_or_else(|| crate::errors::ApiError::BadRequest("Atribuição inválida".into()))?;

    // Estúdio do plano da matrícula.
    let est_mp: i64 = sqlx::query_scalar(
        "SELECT p.estudio_id FROM matricula_plano mp JOIN plano p ON p.id = mp.plano_id WHERE mp.id = $1",
    )
    .bind(body.matricula_plano_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| crate::errors::ApiError::BadRequest("Matrícula (plano) inválida".into()))?;

    // Estúdio do aluno.
    let est_aluno: Option<i64> =
        sqlx::query_scalar::<_, Option<i64>>("SELECT estudio_id FROM usuario WHERE id = $1")
            .bind(body.aluno_id)
            .fetch_optional(pool)
            .await?
            .flatten();

    // TENANCY: instrutora, plano e aluno TÊM que ser do mesmo estúdio.
    if est_atrib != est_mp {
        return Err(crate::errors::ApiError::BadRequest(
            "A instrutora e o plano são de estúdios diferentes".into(),
        ));
    }
    if let Some(ea) = est_aluno {
        if ea != est_atrib {
            return Err(crate::errors::ApiError::BadRequest(
                "O aluno é de outro estúdio".into(),
            ));
        }
    }

    // Permissão: dona do estúdio OU instrutora liberada nele. Aluno nunca.
    if user.is_aluno() {
        return Err(crate::errors::ApiError::Forbidden(
            "Alunos não podem matricular".into(),
        ));
    }
    if user.is_owner() {
        user.require_owns_estudio(pool, est_atrib).await?;
    } else {
        let pode: bool = sqlx::query_scalar(
            "SELECT COALESCE(bool_or(pode_matricular), false) FROM estudio_instrutora \
             WHERE instrutora_id = $1 AND estudio_id = $2",
        )
        .bind(user.user_id)
        .bind(est_atrib)
        .fetch_one(pool)
        .await
        .unwrap_or(false);
        if !pode {
            return Err(crate::errors::ApiError::Forbidden(
                "Você não tem permissão para matricular neste estúdio".into(),
            ));
        }
    }

    let id = services::matricula_service::MatriculaService::create(
        &state.pool,
        body.aluno_id,
        body.atribuicao_id,
        body.matricula_plano_id,
    )
    .await
    .map_err(|e| match e.to_string().contains("lotado")
        || e.to_string().contains("mesmo horário")
    {
        true => crate::errors::ApiError::Conflict(e.to_string()),
        false => crate::errors::ApiError::from(e),
    })?;
    let repo = MatriculaRepo::new(state.pool.inner.clone());
    let m = repo.find(id).await?.unwrap();
    Ok((StatusCode::CREATED, Json(serde_json::json!(m))))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    // Tenancy: matrícula (link de horário) → aluno → estúdio.
    let eid: Option<i64> = sqlx::query_scalar::<_, Option<i64>>(
        "SELECT u.estudio_id FROM matricula m JOIN usuario u ON u.id = m.aluno_id WHERE m.id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await?
    .flatten();
    let eid = eid.ok_or(crate::errors::ApiError::NotFound(format!(
        "Matrícula {} não encontrada",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    let repo = MatriculaRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /matriculas/por_instrutora/ — agrupado por instrutora.
pub async fn por_instrutora(
    State(state): State<AppState>,
) -> ApiResult<Json<serde_json::Value>> {
    let rows: Vec<(i64, String, String, String, i64)> = sqlx::query_as(
        r#"SELECT u.id, u.first_name, u.last_name, u.email, COUNT(m.id)
           FROM usuario u
           LEFT JOIN atribuicao_instrutora ai ON ai.instrutora_id = u.id
           LEFT JOIN matricula m ON m.atribuicao_id = ai.id
           WHERE u.tipo = 'instrutora'
           GROUP BY u.id ORDER BY u.first_name"#,
    )
    .fetch_all(&state.pool.inner)
    .await?;
    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, first, last, email, total)| {
            serde_json::json!({
                "instrutora_id": id,
                "instrutora_nome": format!("{} {}", first, last).trim(),
                "instrutora_email": email,
                "total_matriculas": total,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}
