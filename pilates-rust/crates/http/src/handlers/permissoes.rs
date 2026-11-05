//! Permissões e regras configuráveis do estúdio (RBAC).
//!
//! - `PATCH /api/instrutoras/{id}/permissao` — dona libera/bloqueia matrícula por instrutora.
//! - `GET   /api/estudios/{id}/permissoes`  — lista instrutoras + flag pode_matricular.
//! - `GET   /api/estudios/{id}/regras`      — regras (reposições/mês, antecedência).
//! - `PATCH /api/estudios/{id}/regras`      — atualiza regras (dona only).
//!
//! Todas exigem `AuthUser` dona do estúdio (`require_owner`).

use axum::{
    extract::{Path, State},
    Json,
};
use serde::Deserialize;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

/// Resolve o estúdio da dona autenticada (owner_id = user).
async fn estudio_da_dona(state: &AppState, user: &AuthUser) -> ApiResult<i64> {
    if let Some(eid) = user.estudio_id {
        return Ok(eid);
    }
    let eid: Option<i64> =
        sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id ASC LIMIT 1")
            .bind(user.user_id)
            .fetch_optional(&state.pool.inner)
            .await?;
    eid.ok_or(crate::errors::ApiError::NotFound(
        "Estúdio da dona não encontrado".into(),
    ))
}

#[derive(Debug, Deserialize)]
pub struct PermissaoBody {
    pub pode_matricular: bool,
    pub estudio_id: Option<i64>,
}

/// Dona libera/bloqueia uma instrutora a fazer matrículas.
pub async fn set_permissao_matricula(
    State(state): State<AppState>,
    user: AuthUser,
    Path(instrutora_id): Path<i64>,
    Json(body): Json<PermissaoBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let estudio_id = match body.estudio_id {
        Some(e) if e > 0 => e,
        _ => estudio_da_dona(&state, &user).await?,
    };

    let affected = sqlx::query(
        "UPDATE estudio_instrutora SET pode_matricular = $1 WHERE estudio_id = $2 AND instrutora_id = $3",
    )
    .bind(body.pode_matricular)
    .bind(estudio_id)
    .bind(instrutora_id)
    .execute(&state.pool.inner)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(crate::errors::ApiError::NotFound(
            "Instrutora não está vinculada a este estúdio".into(),
        ));
    }
    Ok(Json(serde_json::json!({
        "instrutora_id": instrutora_id,
        "estudio_id": estudio_id,
        "pode_matricular": body.pode_matricular,
    })))
}

/// Lista instrutoras do estúdio com a flag de permissão (pra tela de configurações).
pub async fn list_permissoes(
    State(state): State<AppState>,
    user: AuthUser,
    Path(estudio_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let rows: Vec<(i64, String, String, bool)> = sqlx::query_as(
        r#"SELECT u.id,
                  TRIM(u.first_name || ' ' || u.last_name) AS nome,
                  u.email,
                  ei.pode_matricular
           FROM estudio_instrutora ei
           JOIN usuario u ON u.id = ei.instrutora_id
           WHERE ei.estudio_id = $1
           ORDER BY u.first_name, u.last_name"#,
    )
    .bind(estudio_id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, nome, email, pode)| {
            serde_json::json!({
                "instrutora_id": id,
                "nome": nome,
                "email": email,
                "pode_matricular": pode,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

/// Regras configuráveis do estúdio.
pub async fn get_regras(
    State(state): State<AppState>,
    user: AuthUser,
    Path(estudio_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let row: Option<(i32, i32, i32, i16, String)> = sqlx::query_as(
        "SELECT max_reposicoes_mes, antecedencia_reposicao_horas, lembrete_aula_horas, dia_pagamento, billing_mode \
         FROM estudio WHERE id = $1",
    )
    .bind(estudio_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let (max, antec, lembrete, dia_pagamento, billing_mode) = row.ok_or(crate::errors::ApiError::NotFound(
        "Estúdio não encontrado".into(),
    ))?;
    Ok(Json(serde_json::json!({
        "max_reposicoes_mes": max,
        "antecedencia_reposicao_horas": antec,
        "lembrete_aula_horas": lembrete,
        "dia_pagamento": dia_pagamento,
        "billing_mode": billing_mode,
    })))
}

#[derive(Debug, Deserialize)]
pub struct RegrasBody {
    pub max_reposicoes_mes: Option<i32>,
    pub antecedencia_reposicao_horas: Option<i32>,
    pub lembrete_aula_horas: Option<i32>,
    pub dia_pagamento: Option<i16>,
    pub billing_mode: Option<String>,
}

pub async fn set_regras(
    State(state): State<AppState>,
    user: AuthUser,
    Path(estudio_id): Path<i64>,
    Json(body): Json<RegrasBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let row: (i32, i32, i32, i16, String) = sqlx::query_as(
        r#"UPDATE estudio
           SET max_reposicoes_mes = COALESCE($2, max_reposicoes_mes),
               antecedencia_reposicao_horas = COALESCE($3, antecedencia_reposicao_horas),
               lembrete_aula_horas = COALESCE($4, lembrete_aula_horas),
               dia_pagamento = COALESCE($5, dia_pagamento),
               billing_mode = COALESCE($6, billing_mode)
           WHERE id = $1
           RETURNING max_reposicoes_mes, antecedencia_reposicao_horas, lembrete_aula_horas, dia_pagamento, billing_mode"#,
    )
    .bind(estudio_id)
    .bind(body.max_reposicoes_mes)
    .bind(body.antecedencia_reposicao_horas)
    .bind(body.lembrete_aula_horas)
    .bind(body.dia_pagamento)
    .bind(body.billing_mode)
    .fetch_optional(&state.pool.inner)
    .await?
    .ok_or(crate::errors::ApiError::NotFound(
        "Estúdio não encontrado".into(),
    ))?;
    Ok(Json(serde_json::json!({
        "max_reposicoes_mes": row.0,
        "antecedencia_reposicao_horas": row.1,
        "lembrete_aula_horas": row.2,
        "dia_pagamento": row.3,
        "billing_mode": row.4,
    })))
}
