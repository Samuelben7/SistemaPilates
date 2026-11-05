//! Handlers de Atribuições — CRUD + alias.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{NaiveTime, Utc};
use db::repos::{atribuicao_repo::AtribuicaoRepo, Repository};
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct AtribuicaoQuery {
    pub instrutora: Option<i64>,
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<AtribuicaoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca de todos.
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    // DTO denormalizado Django-compatível: junta horário + dia + conta vagas.
    let rows: Vec<(i64, i64, i64, i64, i16, NaiveTime, NaiveTime, i32, i64)> = sqlx::query_as(
        r#"SELECT ai.id, ai.instrutora_id, ai.horario_id, h.dia_id, d.dia_semana,
                  h.inicio, h.fim, h.capacidade_por_instrutora,
                  (SELECT COUNT(*) FROM matricula m
                     JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
                     WHERE m.atribuicao_id = ai.id AND mp.status = 'ativo')::bigint AS vagas_ocupadas
           FROM atribuicao_instrutora ai
           JOIN horario_disponivel h ON h.id = ai.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           WHERE ($1::bigint IS NULL OR ai.instrutora_id = $1)
             AND d.estudio_id = $2
           ORDER BY d.dia_semana, h.inicio"#,
    )
    .bind(q.instrutora)
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;

    let arr: Vec<_> = rows
        .into_iter()
        .map(
            |(id, instrutora_id, horario_id, dia_id, dia_semana, inicio, fim, cap, ocupadas)| {
                let disponiveis = (cap as i64 - ocupadas).max(0);
                serde_json::json!({
                    "id": id,
                    "instrutora_id": instrutora_id,
                    "instrutora": instrutora_id,
                    "horario_id": horario_id,
                    "horario": horario_id,
                    "dia_id": dia_id,
                    "dia_nome": crate::handlers::dias::dia_nome(dia_semana),
                    "inicio": inicio,
                    "fim": fim,
                    "horario_str": format!("{} - {}", inicio.format("%H:%M"), fim.format("%H:%M")),
                    "capacidade": cap,
                    "capacidade_por_instrutora": cap,
                    "vagas_ocupadas": ocupadas,
                    "vagas_disponiveis": disponiveis,
                })
            },
        )
        .collect();
    Ok(Json(serde_json::json!(arr)))
}

#[derive(Debug, Deserialize)]
pub struct AtribuicaoCreate {
    // Aceita tanto `instrutora_id`/`horario_id` (Rust) quanto `instrutora`/`horario` (Django).
    #[serde(alias = "instrutora")]
    pub instrutora_id: i64,
    #[serde(alias = "horario")]
    pub horario_id: i64,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<AtribuicaoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    // Tenancy: o horário precisa ser do estúdio da dona.
    let eid: Option<i64> = sqlx::query_scalar(
        "SELECT d.estudio_id FROM horario_disponivel h \
         JOIN dia_disponivel d ON d.id = h.dia_id WHERE h.id = $1",
    )
    .bind(body.horario_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let eid = eid.ok_or_else(|| crate::errors::ApiError::BadRequest("horário inválido".into()))?;
    if user.is_instrutora() {
        if body.instrutora_id != user.user_id {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutora só pode atribuir horários para ela mesma.".into(),
            ));
        }
    } else {
        user.require_owns_estudio(&state.pool.inner, eid).await?;
    }
    // E a instrutora precisa estar vinculada a ESSE estúdio (não de outro).
    let vinc: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
    )
    .bind(body.instrutora_id)
    .bind(eid)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(false);
    if !vinc {
        return Err(crate::errors::ApiError::BadRequest(
            "Essa instrutora não pertence ao seu estúdio".into(),
        ));
    }
    let a = db::schema::DbAtribuicaoInstrutora {
        id: 0,
        instrutora_id: body.instrutora_id,
        horario_id: body.horario_id,
        criada_em: Utc::now(),
    };
    let repo = AtribuicaoRepo::new(state.pool.inner.clone());
    let created = repo.create(&a).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}


#[derive(Debug, Deserialize)]
pub struct AtribuicaoLote {
    #[serde(alias = "instrutora")]
    pub instrutora_id: i64,
    #[serde(default)]
    pub adicionar: Vec<i64>,
    #[serde(default)]
    pub remover: Vec<i64>,
    pub sala_id: Option<i64>,
}

/// POST /api/atribuicoes/lote — aplica várias inclusões/remoções em UMA transação.
/// Mantém uma chamada HTTP por fechamento de modal, reduzindo carga no banco.
pub async fn lote(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<AtribuicaoLote>,
) -> ApiResult<Json<serde_json::Value>> {
    if body.adicionar.is_empty() && body.remover.is_empty() {
        return Ok(Json(serde_json::json!({"adicionados": 0, "removidos": 0})));
    }

    let mut ids = Vec::with_capacity(body.adicionar.len() + body.remover.len());
    ids.extend(body.adicionar.iter().copied());
    ids.extend(body.remover.iter().copied());
    ids.sort_unstable();
    ids.dedup();

    let estudios: Vec<i64> = sqlx::query_scalar(
        r#"SELECT DISTINCT d.estudio_id
           FROM horario_disponivel h
           JOIN dia_disponivel d ON d.id = h.dia_id
           WHERE h.id = ANY($1)"#,
    )
    .bind(&ids)
    .fetch_all(&state.pool.inner)
    .await?;
    if estudios.len() != 1 {
        return Err(crate::errors::ApiError::BadRequest(
            "Horários inválidos ou de estúdios diferentes".into(),
        ));
    }
    let eid = estudios[0];
    if user.is_instrutora() {
        if body.instrutora_id != user.user_id {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutora só pode alterar a própria disponibilidade.".into(),
            ));
        }
    } else {
        user.require_owns_estudio(&state.pool.inner, eid).await?;
    }

    let vinc: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
    )
    .bind(body.instrutora_id)
    .bind(eid)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(false);
    if !vinc {
        return Err(crate::errors::ApiError::BadRequest(
            "Essa instrutora não pertence ao seu estúdio".into(),
        ));
    }

    let sala_id = match body.sala_id {
        Some(sid) => {
            let ok: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM sala WHERE id=$1 AND estudio_id=$2 AND ativo)",
            )
            .bind(sid).bind(eid).fetch_one(&state.pool.inner).await.unwrap_or(false);
            if !ok { return Err(crate::errors::ApiError::BadRequest("Sala inválida".into())); }
            Some(sid)
        }
        None => {
            let modo: Option<String> = sqlx::query_scalar("SELECT salas_modo FROM estudio WHERE id=$1")
                .bind(eid).fetch_optional(&state.pool.inner).await?;
            if modo.as_deref() == Some("obrigatorio") {
                return Err(crate::errors::ApiError::BadRequest(
                    "Este estúdio exige uma sala para cada atribuição".into(),
                ));
            }
            None
        }
    };

    let mut tx = state.pool.inner.begin().await?;
    let mut removidos = 0u64;
    for horario_id in &body.remover {
        let r = sqlx::query(
            "DELETE FROM atribuicao_instrutora WHERE instrutora_id = $1 AND horario_id = $2",
        )
        .bind(body.instrutora_id)
        .bind(horario_id)
        .execute(&mut *tx)
        .await?;
        removidos += r.rows_affected();
    }
    let mut adicionados = 0u64;
    for horario_id in &body.adicionar {
        let r = sqlx::query(
            r#"INSERT INTO atribuicao_instrutora (instrutora_id, horario_id, criada_em, sala_id)
               SELECT $1, $2, NOW(), $3
               WHERE NOT EXISTS (
                 SELECT 1 FROM atribuicao_instrutora
                 WHERE instrutora_id = $1 AND horario_id = $2
               )"#,
        )
        .bind(body.instrutora_id)
        .bind(horario_id)
        .bind(sala_id)
        .execute(&mut *tx)
        .await?;
        adicionados += r.rows_affected();
    }
    tx.commit().await?;

    Ok(Json(serde_json::json!({
        "adicionados": adicionados,
        "removidos": removidos,
    })))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    // Tenancy: atribuição → horário → dia → estúdio.
    let eid: Option<i64> = sqlx::query_scalar(
        "SELECT d.estudio_id FROM atribuicao_instrutora ai \
         JOIN horario_disponivel h ON h.id = ai.horario_id \
         JOIN dia_disponivel d ON d.id = h.dia_id WHERE ai.id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let eid = eid.ok_or(crate::errors::ApiError::NotFound(format!(
        "Atribuição {} não encontrada",
        id
    )))?;
    if user.is_instrutora() {
        let dono: Option<i64> = sqlx::query_scalar(
            "SELECT instrutora_id FROM atribuicao_instrutora WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&state.pool.inner)
        .await?;
        if dono != Some(user.user_id) {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutora só pode remover horários dela mesma.".into(),
            ));
        }
    } else {
        user.require_owns_estudio(&state.pool.inner, eid).await?;
    }
    let repo = AtribuicaoRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /atribuicoes_instrutoras/ — alias legado.
pub async fn atribuicoes_instrutoras(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<AtribuicaoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    list(State(state), user, Query(q)).await
}
