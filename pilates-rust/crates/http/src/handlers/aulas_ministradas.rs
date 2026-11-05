//! Handlers de Aulas Ministradas — CRUD + actions (com DTOs denormalizados).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{NaiveDate, NaiveTime};
use pilates_core::domain::status::StatusAula;
use serde::Deserialize;

use crate::{dto::aula_to_dto, errors::ApiResult, state::AppState};
use db::repos::Repository as _;

#[derive(Debug, Deserialize)]
pub struct AulaListQuery {
    pub mes: Option<i16>,
    pub ano: Option<i32>,
    pub instrutora: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    Query(q): Query<AulaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let aulas = if let (Some(mes), Some(ano), Some(inst)) = (q.mes, q.ano, q.instrutora) {
        repo.list_by_instrutora_mes(inst, mes, ano).await?
    } else {
        repo.list().await?
    };
    let mut dtos = Vec::with_capacity(aulas.len());
    for a in aulas {
        let aluno_nome = aluno_nome_from_id(&state, a.matricula_plano_id).await;
        let instrutora_nome = instrutora_nome_from_id(&state, a.instrutora_id).await;
        let plano_nome = plano_nome_from_matricula_plano(&state, a.matricula_plano_id).await;
        dtos.push(aula_to_dto(&a, &aluno_nome, &instrutora_nome, &plano_nome));
    }
    Ok(Json(serde_json::json!(dtos)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let a = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Aula {} não encontrada", id),
    ))?;
    let aluno_nome = aluno_nome_from_id(&state, a.matricula_plano_id).await;
    let instrutora_nome = instrutora_nome_from_id(&state, a.instrutora_id).await;
    let plano_nome = plano_nome_from_matricula_plano(&state, a.matricula_plano_id).await;
    Ok(Json(aula_to_dto(&a, &aluno_nome, &instrutora_nome, &plano_nome)))
}

#[derive(Debug, Deserialize)]
pub struct RegistrarAulaBody {
    pub matricula_plano: i64,
    pub atribuicao: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    pub status: String,
    pub observacoes: Option<String>,
    pub instrutora_id: Option<i64>,
}

pub async fn registrar(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<RegistrarAulaBody>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let status = StatusAula::from_str(&body.status)
        .ok_or_else(|| crate::errors::ApiError::BadRequest(format!("status inválido: {}", body.status)))?;

    // Trava de data: não marcar aulas de datas futuras como DADAS.
    // Só bloqueia status com aula_dada=true (finalizada / nao_compareceu) — não dá
    // pra dizer que uma aula futura já aconteceu. Cancelamentos com antecedência
    // (ausencia_justificada / ausencia_profissional) e "aguardando" são liberados
    // no futuro, pois é justamente o fluxo de cancelar/repor.
    // - instrutora: só hoje ou antes. dona (estudio): até amanhã. admin: sem trava.
    // Editar o passado é livre (datas passadas sempre passam na trava).
    let (_, marca_como_dada, _) = status.flags_por_status();
    if marca_como_dada {
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        let max_data = match user.tipo.as_str() {
            "admin" => body.data_aula,                     // sem trava
            "estudio" => hoje + chrono::Duration::days(1), // pode marcar amanhã
            _ => hoje,                                     // instrutora e demais: só hoje/passado
        };
        if body.data_aula > max_data {
            return Err(crate::errors::ApiError::BadRequest(
                "Não é permitido marcar aulas de datas futuras como dadas.".into(),
            ));
        }
    }
    // instrutora_id: usa o do body OU infere da atribuição (Django não exigia).
    let instrutora_id = match body.instrutora_id {
        Some(i) => i,
        None => match body.atribuicao {
            Some(atrib) => sqlx::query_scalar::<_, i64>(
                "SELECT instrutora_id FROM atribuicao_instrutora WHERE id = $1",
            )
            .bind(atrib)
            .fetch_optional(&state.pool.inner)
            .await?
            .ok_or_else(|| {
                crate::errors::ApiError::BadRequest(
                    "instrutora_id não informado e atribuição inválida".into(),
                )
            })?,
            None => {
                return Err(crate::errors::ApiError::BadRequest(
                    "instrutora_id ou atribuicao é obrigatório".into(),
                ))
            }
        },
    };

    // Permissão: instrutora pode criar a primeira marcação do seu horário;
    // qualquer alteração posterior de uma aula já registrada é exclusiva da dona.
    let estudio_id: Option<i64> = sqlx::query_scalar(
        r#"SELECT p.estudio_id
           FROM matricula_plano mp JOIN plano p ON p.id = mp.plano_id
           WHERE mp.id = $1"#,
    )
    .bind(body.matricula_plano)
    .fetch_optional(&state.pool.inner)
    .await?;
    let is_owner = match estudio_id {
        Some(eid) if user.is_owner() => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM estudio WHERE id = $1 AND owner_id = $2)",
        )
        .bind(eid)
        .bind(user.user_id)
        .fetch_one(&state.pool.inner)
        .await
        .unwrap_or(false),
        _ => user.tipo == "admin",
    };
    let aula_existente: Option<(i64, String)> = sqlx::query_as(
        r#"SELECT id, status FROM aula_ministrada
           WHERE matricula_plano_id = $1 AND data_aula = $2 AND horario_inicio = $3"#,
    )
    .bind(body.matricula_plano)
    .bind(body.data_aula)
    .bind(body.horario_inicio)
    .fetch_optional(&state.pool.inner)
    .await?;
    let instrutora_responsavel = user.is_instrutora() && user.user_id == instrutora_id;
    // Instrutora só altera status no dia da aula. A dona pode corrigir qualquer dia.
    if user.is_instrutora() {
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        if body.data_aula != hoje {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutoras só podem alterar o status no dia da aula.".into(),
            ));
        }
    }
    if let Some((_id, status_atual)) = &aula_existente {
        // A instrutora pode finalizar/marcar uma aula que o aluno confirmou ou
        // que ainda está aguardando; depois disso, só a dona altera.
        let instrutora_pode_transicionar = instrutora_responsavel
            && matches!(status_atual.as_str(), "aguardando" | "confirmado");
        if !is_owner && !instrutora_pode_transicionar {
            return Err(crate::errors::ApiError::Forbidden(
                "Somente a dona do estúdio pode alterar uma aula já registrada.".into(),
            ));
        }
    } else if !is_owner && !instrutora_responsavel {
        return Err(crate::errors::ApiError::Forbidden(
            "Somente a dona ou a instrutora responsável pode registrar esta aula.".into(),
        ));
    }

    let input = services::aula_service::RegistrarAulaInput {
        matricula_plano_id: body.matricula_plano,
        instrutora_id,
        atribuicao_id: body.atribuicao,
        data_aula: body.data_aula,
        horario_inicio: body.horario_inicio,
        horario_fim: body.horario_fim,
        status,
        observacoes: body.observacoes,
        forcar_reposicao: user.is_owner(), // dona concede reposição no mês vigente
    };
    let id = services::aula_service::AulaService::registrar(&state.pool.inner, input).await?;
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let aula = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound("aula não encontrada".into()))?;
    let aluno_nome = aluno_nome_from_id(&state, aula.matricula_plano_id).await;
    let instrutora_nome = instrutora_nome_from_id(&state, aula.instrutora_id).await;
    let plano_nome = plano_nome_from_matricula_plano(&state, aula.matricula_plano_id).await;

    // Push pra dona do estúdio (fire-and-forget): aula dada / falta.
    // Gated pelas preferências do estúdio: notif_aula_finalizada / notif_aluno_faltou.
    {
        let pool = state.pool.inner.clone();
        let cache = state.cache.clone();
        let aula_id = id;
        let status_str = body.status.clone();
        let aluno = aluno_nome.clone();
        let instrutora = instrutora_nome.clone();
        let queue = state.push_queue.clone();
        tokio::spawn(async move {
            let row: Option<(i64, i64)> = sqlx::query_as(
                r#"SELECT e.id, e.owner_id FROM aula_ministrada a
                   JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
                   JOIN plano p ON p.id = mp.plano_id
                   JOIN estudio e ON e.id = p.estudio_id
                   WHERE a.id = $1"#,
            )
            .bind(aula_id)
            .fetch_optional(&pool)
            .await
            .ok()
            .flatten();
            let Some((estudio_id, owner_id)) = row else { return; };

            // Gate por flag do estúdio.
            let cfg = services::notif_config_cache::get(&cache, &pool, estudio_id)
                .await
                .unwrap_or(services::notif_config_cache::NotifCfg::all_on());
            let habilitado = match status_str.as_str() {
                "finalizada" => cfg.aula_finalizada,
                "nao_compareceu" => cfg.aluno_faltou,
                "ausencia_justificada" | "ausencia_profissional" => cfg.aluno_marcou_ausencia,
                _ => false,
            };
            if !habilitado { return; }

            let (titulo, corpo) = match status_str.as_str() {
                "finalizada" => (
                    "Aula realizada ✅",
                    format!("{} finalizou a aula com {}", instrutora, aluno),
                ),
                "nao_compareceu" => (
                    "Falta registrada ⚠️",
                    format!("{} não compareceu (instrutora {})", aluno, instrutora),
                ),
                "ausencia_justificada" => (
                    "Ausência justificada",
                    format!("{} registrou ausência justificada (instrutora {})", aluno, instrutora),
                ),
                "ausencia_profissional" => (
                    "Ausência do profissional",
                    format!("{} registrou ausência profissional (instrutora {})", aluno, instrutora),
                ),
                _ => return,
            };
            let _ = queue
                .enqueue(services::push_queue::PushJob {
                    user_id: owner_id,
                    title: titulo.to_string(),
                    body: corpo,
                    data: serde_json::json!({"tipo": "aula", "status": status_str, "aula_id": aula_id}),
                    attempts: 0,
                })
                .await;
        });
    }

    Ok((
        StatusCode::CREATED,
        Json(aula_to_dto(&aula, &aluno_nome, &instrutora_nome, &plano_nome)),
    ))
}

#[derive(Debug, Deserialize)]
pub struct AtualizarStatusBody {
    pub status: String,
}

pub async fn atualizar_status(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<AtualizarStatusBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let status = StatusAula::from_str(&body.status)
        .ok_or_else(|| crate::errors::ApiError::BadRequest(format!("status inválido: {}", body.status)))?;
    let repo = db::repos::aula_repo::AulaRepo::new(state.pool.inner.clone());
    let atual = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!(
            "Aula {} não encontrada",
            id
        )))?;
    if user.is_instrutora() {
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        if atual.instrutora_id != user.user_id || atual.data_aula != hoje {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutoras só podem alterar o status da própria aula no dia dela.".into(),
            ));
        }
    } else if !user.is_owner() && !user.is_admin() {
        return Err(crate::errors::ApiError::Forbidden(
            "Sem permissão para alterar o status da aula.".into(),
        ));
    }
    let input = services::aula_service::RegistrarAulaInput {
        matricula_plano_id: atual.matricula_plano_id,
        instrutora_id: atual.instrutora_id,
        atribuicao_id: atual.atribuicao_id,
        data_aula: atual.data_aula,
        horario_inicio: atual.horario_inicio,
        horario_fim: atual.horario_fim,
        status,
        observacoes: atual.observacoes.clone(),
        forcar_reposicao: false, // edição por id não é o fluxo de concessão da dona
    };
    let _ = services::aula_service::AulaService::registrar(&state.pool.inner, input).await?;
    let novo = repo.find(id).await?.unwrap();
    let aluno_nome = aluno_nome_from_id(&state, novo.matricula_plano_id).await;
    let instrutora_nome = instrutora_nome_from_id(&state, novo.instrutora_id).await;
    let plano_nome = plano_nome_from_matricula_plano(&state, novo.matricula_plano_id).await;
    Ok(Json(aula_to_dto(&novo, &aluno_nome, &instrutora_nome, &plano_nome)))
}

#[derive(Debug, Deserialize)]
pub struct RecalcularValoresBody {
    pub estudio_id: Option<i64>,
}

pub async fn recalcular_valores(
    State(state): State<AppState>,
    Json(body): Json<RecalcularValoresBody>,
) -> ApiResult<Json<serde_json::Value>> {
    // estudio_id do body OU primeiro estudio cadastrado (front manda {}).
    let estudio_id = match body.estudio_id {
        Some(e) if e > 0 => e,
        _ => sqlx::query_scalar::<_, i64>("SELECT id FROM estudio ORDER BY id ASC LIMIT 1")
            .fetch_optional(&state.pool.inner)
            .await?
            .unwrap_or(0),
    };
    let count =
        services::aula_service::AulaService::recalcular_valores_estudio(&state.pool.inner, estudio_id)
            .await?;
    Ok(Json(serde_json::json!({
        "atualizadas": count,
        "message": format!("{} aulas recalculadas", count)
    })))
}

async fn aluno_nome_from_id(state: &AppState, matricula_plano_id: i64) -> String {
    let row: Option<String> = sqlx::query_scalar(
        r#"SELECT TRIM(u.first_name || ' ' || u.last_name)
           FROM usuario u
           JOIN matricula_plano mp ON mp.aluno_id = u.id
           WHERE mp.id = $1"#,
    )
    .bind(matricula_plano_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    row.unwrap_or_default()
}

async fn instrutora_nome_from_id(state: &AppState, instrutora_id: i64) -> String {
    let row: Option<String> = sqlx::query_scalar(
        "SELECT TRIM(first_name || ' ' || last_name) FROM usuario WHERE id = $1",
    )
    .bind(instrutora_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    row.unwrap_or_default()
}

async fn plano_nome_from_matricula_plano(state: &AppState, mp_id: i64) -> String {
    sqlx::query_scalar(
        "SELECT p.nome FROM plano p JOIN matricula_plano mp ON mp.plano_id = p.id WHERE mp.id = $1",
    )
    .bind(mp_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten()
    .unwrap_or_default()
}
