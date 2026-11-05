//! Handlers de Alunos — CRUD + action /{id}/horarios/.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use db::repos::{Repository, usuario_repo::UsuarioRepo};
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct AlunoListQuery {
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<AlunoListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = UsuarioRepo::new(state.pool.inner.clone());
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca todos.
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all = repo.list_alunos_by_estudio(eid).await?;
    Ok(Json(serde_json::json!(all)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = UsuarioRepo::new(state.pool.inner.clone());
    let u = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Aluno {} não encontrado", id),
    ))?;
    Ok(Json(serde_json::json!(u)))
}

#[derive(Debug, Deserialize)]
pub struct AlunoCreate {
    /// estudio_id do aluno. Opcional — se não vier, busca-se o primeiro estudio
    /// cadastrado (cenário dev/local). Em produção multi-tenant, este endpoint
    /// exigirá auth + descoberta automática via JWT — implementado na Fase 5.
    pub estudio_id: Option<i64>,
    pub first_name: String,
    pub last_name: Option<String>,
    pub email: String,
    pub cpf_cnpj: Option<String>,
    pub password: String,
}

pub async fn create(
    State(state): State<AppState>,
    Json(body): Json<AlunoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    // Resolve estudio_id: usa o do body OU o primeiro estudio cadastrado
    let estudio_id = if let Some(eid) = body.estudio_id {
        eid
    } else {
        let row: Option<i64> = sqlx::query_scalar("SELECT id FROM estudio ORDER BY id ASC LIMIT 1")
            .fetch_optional(&state.pool.inner)
            .await
            .ok()
            .flatten();
        match row {
            Some(id) => id,
            None => {
                return Err(crate::errors::ApiError::BadRequest(
                    "estudio_id é obrigatório (nenhum estudio cadastrado para inferir)".into(),
                ));
            }
        }
    };

    let id = services::usuario_service::UsuarioService::create_aluno(
        &state.pool,
        estudio_id,
        body.first_name.clone(),
        body.last_name.clone().unwrap_or_default(),
        &body.email,
        body.cpf_cnpj.as_deref().unwrap_or(""),
        &body.password,
    )
    .await?;

    // Envia email com as credenciais iniciais (fire-and-forget).
    {
        let email = state.email.clone();
        let to = body.email.clone();
        let nome = body.first_name.clone();
        let senha = body.password.clone();
        tokio::spawn(async move {
            if let Err(e) = email.send_credentials(&to, &nome, &to, &senha).await {
                tracing::error!("Falha ao enviar email de credenciais (aluno {id}): {e}");
            }
        });
    }

    let repo = UsuarioRepo::new(state.pool.inner.clone());
    let u = repo.find(id).await?.unwrap();
    Ok((StatusCode::CREATED, Json(serde_json::json!(u))))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    // Tenancy: aluno precisa ser do estúdio da dona.
    let eid: Option<i64> =
        sqlx::query_scalar::<_, Option<i64>>("SELECT estudio_id FROM usuario WHERE id = $1 AND tipo = 'aluno'")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?
            .flatten();
    let eid = eid.ok_or(crate::errors::ApiError::NotFound(format!(
        "Aluno {} não encontrado",
        id
    )))?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    sqlx::query("DELETE FROM usuario WHERE id = $1 AND tipo = 'aluno'")
        .bind(id)
        .execute(&state.pool.inner)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /alunos/pendentes-evolucao — lista alunos que precisam de evolução.
///
/// Query params:
/// - `modo=instrutora&instrutora_id=N` → só aulas dessa instrutora
/// - `modo=estudio&estudio_id=N`       → todas as instrutoras do estúdio (auditoria)
/// - sem params                         → default estúdio 1 (dev)
pub async fn pendentes_evolucao(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(_q): Query<PendentesQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // RBAC: aluno não vê; instrutora só as dela; dona vê tudo do estúdio.
    if user.is_aluno() {
        return Err(crate::errors::ApiError::Forbidden(
            "Alunos não acessam pendências de evolução".into(),
        ));
    }
    // Sessão sem evolução ainda = a aula (aluno+data) não tem registro em `evolucao`.
    let sem_evolucao = "NOT EXISTS (SELECT 1 FROM evolucao e \
                        WHERE e.aluno_id = mp.aluno_id AND e.data_sessao = a.data_aula)";

    let rows: Vec<(i64, String, i64, chrono::NaiveDate, chrono::NaiveTime, i64, String, i64)> =
        if user.is_instrutora() {
            // Força a instrutora autenticada (ignora instrutora_id do query).
            let sql = format!(
                r#"SELECT a.id, u.first_name || ' ' || u.last_name AS aluno,
                          a.instrutora_id, a.data_aula, a.horario_inicio,
                          mp.id AS matricula_plano_id, a.status, mp.aluno_id
                   FROM aula_ministrada a
                   JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
                   JOIN usuario u ON u.id = mp.aluno_id
                   WHERE a.instrutora_id = $1
                     AND a.status IN ('finalizada','nao_compareceu')
                     AND {sem_evolucao}
                   ORDER BY a.data_aula DESC, a.horario_inicio DESC"#,
            );
            sqlx::query_as(&sql)
                .bind(user.user_id)
                .fetch_all(&state.pool.inner)
                .await?
        } else {
            // Dona: todas as pendências do seu estúdio.
            let sql = format!(
                r#"SELECT a.id, u.first_name || ' ' || u.last_name AS aluno,
                          a.instrutora_id, a.data_aula, a.horario_inicio,
                          mp.id AS matricula_plano_id, a.status, mp.aluno_id
                   FROM aula_ministrada a
                   JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
                   JOIN usuario u ON u.id = mp.aluno_id
                   JOIN plano p ON p.id = mp.plano_id
                   JOIN estudio est ON est.id = p.estudio_id
                   WHERE a.status IN ('finalizada','nao_compareceu')
                     AND est.owner_id = $1
                     AND {sem_evolucao}
                   ORDER BY a.data_aula DESC, a.horario_inicio DESC
                   LIMIT 200"#,
            );
            sqlx::query_as(&sql)
                .bind(user.user_id)
                .fetch_all(&state.pool.inner)
                .await?
        };

    let list: Vec<_> = rows
        .into_iter()
        .map(
            |(aula_id, aluno, instrutora_id, data, hora, mp_id, status, aluno_id)| {
                serde_json::json!({
                    "aula_id": aula_id,
                    "aluno_nome": aluno,
                    "aluno_id": aluno_id,
                    "instrutora_id": instrutora_id,
                    "data_aula": data.to_string(),
                    "horario_inicio": hora.to_string(),
                    "matricula_plano_id": mp_id,
                    "status": status,
                })
            },
        )
        .collect();

    Ok(Json(serde_json::json!({
        "total": list.len(),
        "pendencias": list,
    })))
}

#[derive(Debug, Deserialize)]
pub struct PendentesQuery {
    pub modo: Option<String>, // "instrutora" | "estudio"
    pub instrutora_id: Option<i64>,
    pub estudio_id: Option<i64>,
}

/// GET /alunos/{id}/horarios/ — matrículas de horário do aluno.
pub async fn horarios(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let rows: Vec<(i64, i64, i64, i64, NaiveTime, NaiveTime, i32)> = sqlx::query_as(
        r#"SELECT m.id, m.atribuicao_id, m.matricula_plano_id,
                  ai.horario_id, h.inicio, h.fim, h.duracao_minutos
           FROM matricula m
           JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
           JOIN horario_disponivel h ON h.id = ai.horario_id
           WHERE m.aluno_id = $1"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await?;
    let list: Vec<_> = rows
        .into_iter()
        .map(|(mid, aid, mpid, hid, ini, fim, dur)| {
            serde_json::json!({
                "id": mid,
                "atribuicao_id": aid,
                "matricula_plano_id": mpid,
                "horario_id": hid,
                "inicio": ini.to_string(),
                "fim": fim.to_string(),
                "duracao_minutos": dur,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

use chrono::NaiveTime;
