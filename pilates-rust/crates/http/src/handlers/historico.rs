//! Histórico paginado de alunos atendidos pelo estúdio.

use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::Deserialize;
use std::time::Duration;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

#[derive(Debug, Deserialize)]
pub struct HistoricoQuery {
    pub periodo: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

pub async fn alunos(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<HistoricoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let periodo = q.periodo.unwrap_or_else(|| "mes".to_string());
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let cache_key = format!("hist:alunos:{}:{}:{}:{}", eid, periodo, page, page_size);
    if let Ok(Some(cached)) = state.cache.get::<serde_json::Value>(&cache_key).await {
        return Ok(Json(cached));
    }
    let data_filter = match periodo.as_str() {
        "semana" => "a.data_aula >= date_trunc('week', CURRENT_DATE)::date",
        "ano" => "a.data_aula >= date_trunc('year', CURRENT_DATE)::date",
        "todos" => "TRUE",
        _ => "a.data_aula >= date_trunc('month', CURRENT_DATE)::date",
    };
    let offset = (page - 1) * page_size;

    let total: i64 = sqlx::query_scalar(&format!(
        r#"SELECT COUNT(DISTINCT u.id)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           JOIN usuario u ON u.id = mp.aluno_id
           WHERE p.estudio_id = $1 AND {data_filter}"#
    ))
    .bind(eid)
    .fetch_one(&state.pool.inner)
    .await?;

    let rows: Vec<(i64, String, String, String, i64, i64, i64, chrono::NaiveDate)> =
        sqlx::query_as(&format!(
            r#"SELECT u.id,
                      u.first_name,
                      u.last_name,
                      u.email,
                      COUNT(a.id)::bigint,
                      COUNT(a.id) FILTER (WHERE a.status = 'finalizada')::bigint,
                      COUNT(a.id) FILTER (WHERE a.status IN ('nao_compareceu','ausencia_justificada','ausencia_profissional'))::bigint,
                      MAX(a.data_aula)
               FROM aula_ministrada a
               JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
               JOIN plano p ON p.id = mp.plano_id
               JOIN usuario u ON u.id = mp.aluno_id
               WHERE p.estudio_id = $1 AND {data_filter}
               GROUP BY u.id
               ORDER BY MAX(a.data_aula) DESC
               LIMIT $2 OFFSET $3"#
        ))
        .bind(eid)
        .bind(page_size)
        .bind(offset)
        .fetch_all(&state.pool.inner)
        .await?;

    let alunos: Vec<_> = rows
        .into_iter()
        .map(|(id, first, last, email, total_aulas, finalizadas, faltas, ultima)| {
            serde_json::json!({
                "id": id,
                "nome": format!("{} {}", first, last).trim(),
                "email": email,
                "total_aulas": total_aulas,
                "finalizadas": finalizadas,
                "faltas": faltas,
                "ultima_aula": ultima.to_string(),
            })
        })
        .collect();

    let body = serde_json::json!({
        "periodo": periodo,
        "page": page,
        "page_size": page_size,
        "total": total,
        "total_pages": ((total + page_size - 1) / page_size).max(1),
        "alunos": alunos,
    });
    let _ = state.cache.set(&cache_key, &body, Duration::from_secs(60)).await;
    Ok(Json(body))
}

/// GET /api/estudio/historico/alunos/{id} — todas as aulas do aluno, paginadas.
pub async fn aluno_aulas(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Query(q): Query<HistoricoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user.estudio_atual(&state.pool.inner).await.ok_or_else(|| {
        crate::errors::ApiError::Forbidden("Usuário sem estúdio associado".into())
    })?;
    let periodo = q.periodo.unwrap_or_else(|| "mes".to_string());
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let date_filter = match periodo.as_str() {
        "semana" => "a.data_aula >= date_trunc('week', CURRENT_DATE)::date",
        "ano" => "a.data_aula >= date_trunc('year', CURRENT_DATE)::date",
        "todos" => "TRUE",
        _ => "a.data_aula >= date_trunc('month', CURRENT_DATE)::date",
    };
    let cache_key = format!(
        "hist:aluno:{}:{}:{}:{}:{}",
        eid, aluno_id, periodo, page, page_size
    );
    if let Ok(Some(cached)) = state.cache.get::<serde_json::Value>(&cache_key).await {
        return Ok(Json(cached));
    }

    let total: i64 = sqlx::query_scalar(&format!(
        r#"SELECT COUNT(*)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $1 AND mp.aluno_id = $2 AND {date_filter}"#
    ))
    .bind(eid)
    .bind(aluno_id)
    .fetch_one(&state.pool.inner)
    .await?;

    let rows: Vec<(
        i64,
        chrono::NaiveDate,
        chrono::NaiveTime,
        chrono::NaiveTime,
        String,
        String,
        String,
        Option<f64>,
        Option<String>,
    )> = sqlx::query_as(&format!(
        r#"SELECT a.id, a.data_aula, a.horario_inicio, a.horario_fim,
                  a.status, p.nome AS plano_nome,
                  TRIM(i.first_name || ' ' || i.last_name) AS instrutora_nome,
                  a.valor_instrutora::float8,
                  sub.first_name
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           JOIN usuario i ON i.id = a.instrutora_id
           LEFT JOIN usuario sub ON sub.id = a.substituicao_de_instrutora_id
           WHERE p.estudio_id = $1 AND mp.aluno_id = $2 AND {date_filter}
           ORDER BY a.data_aula DESC, a.horario_inicio DESC
           LIMIT $3 OFFSET $4"#
    ))
    .bind(eid)
    .bind(aluno_id)
    .bind(page_size)
    .bind(offset)
    .fetch_all(&state.pool.inner)
    .await?;

    let aulas: Vec<_> = rows
        .into_iter()
        .map(|(id, data, inicio, fim, status, plano, instrutora, valor, substituiu)| {
            serde_json::json!({
                "id": id,
                "data": data.to_string(),
                "horario_inicio": inicio.to_string(),
                "horario_fim": fim.to_string(),
                "status": status,
                "plano": plano,
                "instrutora": instrutora,
                "valor_instrutora": valor.unwrap_or(0.0),
                "substituiu": substituiu,
            })
        })
        .collect();
    let body = serde_json::json!({
        "aluno_id": aluno_id,
        "periodo": periodo,
        "page": page,
        "page_size": page_size,
        "total": total,
        "total_pages": ((total + page_size - 1) / page_size).max(1),
        "aulas": aulas,
    });
    let _ = state.cache.set(&cache_key, &body, Duration::from_secs(60)).await;
    Ok(Json(body))
}
