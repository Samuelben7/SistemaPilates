//! Handlers de Evolução (prontuário).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub aluno_id: Option<i64>,
    pub estudio: Option<i64>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Value>> {
    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    let list = if let Some(aluno_id) = q.aluno_id {
        svc.list_by_aluno(aluno_id).await.map_err(crate::errors::ApiError::from)?
    } else {
        let repo = db::repos::evolucao_repo::EvolucaoRepo::new(state.pool.inner.clone());
        repo.list_all().await.map_err(crate::errors::ApiError::from)?
    };

    // Compatibilidade: sem `page` explícito, mantém o contrato antigo (array).
    // Com paginação, devolve envelope com metadados (results/count/...).
    if q.page.is_none() && q.page_size.is_none() {
        return Ok(Json(serde_json::json!(list)));
    }

    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let total = list.len();
    let total_pages = ((total + page_size as usize - 1) / page_size as usize).max(1);
    let offset = ((page - 1) as usize) * page_size as usize;
    let results: Vec<_> = list.into_iter().skip(offset).take(page_size as usize).collect();
    Ok(Json(serde_json::json!({
        "count": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "results": results,
    })))
}

/// GET /api/evolucoes/alunos
/// Lista todos os alunos com evolução/pendências para a dona ou para a
/// instrutora (somente alunos que ela atende). É a base da tela de histórico.
pub async fn alunos_com_evolucao(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
) -> ApiResult<Json<Value>> {
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let instrutora_id = if user.is_instrutora() {
        Some(user.user_id)
    } else if user.is_owner() {
        None
    } else {
        return Err(crate::errors::ApiError::Forbidden(
            "Sem permissão para ver evoluções".into(),
        ));
    };

    let rows: Vec<(i64, String, String, Option<chrono::NaiveDate>, i64, i64)> = sqlx::query_as(
        r#"SELECT u.id, u.first_name, u.last_name,
                  (SELECT MAX(e.data_sessao) FROM evolucao e
                     WHERE e.aluno_id = u.id AND e.estudio_id = $1),
                  (SELECT COUNT(*) FROM evolucao e
                     WHERE e.aluno_id = u.id AND e.estudio_id = $1),
                  (SELECT COUNT(*) FROM aula_ministrada a
                     JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
                     WHERE mp.aluno_id = u.id
                       AND a.status IN ('finalizada','nao_compareceu')
                       AND ($2::BIGINT IS NULL OR a.instrutora_id = $2)
                       AND NOT EXISTS (
                         SELECT 1 FROM evolucao e2
                         WHERE e2.aluno_id = mp.aluno_id AND e2.data_sessao = a.data_aula
                       ))
           FROM usuario u
           WHERE u.tipo = 'aluno' AND u.estudio_id = $1 AND u.is_active = TRUE
             AND EXISTS (
               SELECT 1 FROM aula_ministrada a2
               JOIN matricula_plano mp2 ON mp2.id = a2.matricula_plano_id
               WHERE mp2.aluno_id = u.id
                 AND ($2::BIGINT IS NULL OR a2.instrutora_id = $2)
             )
           ORDER BY u.first_name, u.last_name"#,
    )
    .bind(eid)
    .bind(instrutora_id)
    .fetch_all(&state.pool.inner)
    .await?;

    let alunos: Vec<_> = rows
        .into_iter()
        .map(|(id, first, last, ultima, total, pendentes)| {
            json!({
                "id": id,
                "nome": format!("{} {}", first, last).trim(),
                "ultima_evolucao": ultima.map(|d| d.to_string()),
                "total_evolucoes": total,
                "pendencias": pendentes,
            })
        })
        .collect();
    Ok(Json(json!(alunos)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Value>> {
    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    let e = svc.detail(id).await.map_err(crate::errors::ApiError::from)?;
    Ok(Json(serde_json::json!(e)))
}

#[derive(Debug, Deserialize)]
pub struct CreateBody {
    pub aluno_id: i64,
    pub matricula_plano_id: i64,
    pub estudio_id: Option<i64>,
    pub data_sessao: Option<chrono::NaiveDate>,
    pub dor_chegada_tem: Option<bool>,
    pub dor_chegada_escala: Option<i16>,
    pub dor_saida_tem: Option<bool>,
    pub dor_saida_escala: Option<i16>,
    pub power_house: Option<String>,
    pub observacoes: Option<String>,
    pub mapa_corporal: Value,
    /// ID de quem está registrando (em produção, virá do JWT).
    pub registrado_por_id: Option<i64>,
}

pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<CreateBody>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    // Só dona ou instrutora registram evolução.
    if user.is_aluno() {
        return Err(crate::errors::ApiError::Forbidden(
            "Alunos não registram evolução".into(),
        ));
    }
    let estudio_id = if let Some(eid) = body.estudio_id {
        eid
    } else {
        // Fallback: pega o primeiro estudio cadastrado (dev/local)
        let row: Option<i64> =
            sqlx::query_scalar("SELECT id FROM estudio ORDER BY id ASC LIMIT 1")
                .fetch_optional(&state.pool.inner)
                .await
                .map_err(crate::errors::ApiError::from)?;
        row.ok_or_else(|| {
            crate::errors::ApiError::BadRequest(
                "estudio_id é obrigatório (nenhum estudio cadastrado)".into(),
            )
        })?
    };

    // Quem registra = usuário autenticado (fallback pro body por compat).
    let registrado_por_id = body.registrado_por_id.unwrap_or(user.user_id);

    // Erro de validação deve ser 400 amigável, não 500 interno.
    if let Some(data_sessao) = body.data_sessao {
        let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
        if data_sessao > hoje + chrono::Duration::days(1) {
            return Err(crate::errors::ApiError::BadRequest(
                "A data da sessão não pode ser futura.".into(),
            ));
        }
    }

    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    let input = services::evolucao_service::CreateEvolucao {
        aluno_id: body.aluno_id,
        matricula_plano_id: body.matricula_plano_id,
        estudio_id,
        registrado_por_id,
        data_sessao: body.data_sessao,
        dor_chegada_tem: body.dor_chegada_tem.unwrap_or(false),
        dor_chegada_escala: body.dor_chegada_escala,
        dor_saida_tem: body.dor_saida_tem.unwrap_or(false),
        dor_saida_escala: body.dor_saida_escala,
        power_house: body.power_house,
        observacoes: body.observacoes,
        mapa_corporal: body.mapa_corporal,
    };
    let created = svc
        .create(input)
        .await
        .map_err(crate::errors::ApiError::from)?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

#[derive(Debug, Deserialize)]
pub struct BulkTurmaBody {
    pub aula_id: i64,
    pub dor_chegada_tem: Option<bool>,
    pub dor_chegada_escala: Option<i16>,
    pub dor_saida_tem: Option<bool>,
    pub dor_saida_escala: Option<i16>,
    pub power_house: Option<String>,
    pub observacoes: Option<String>,
    pub mapa_corporal: Value,
}

/// POST /api/evolucoes/turma
/// Aplica o mesmo prontuário a todos os alunos ainda pendentes da mesma
/// aula (atribuição + data + horário). A dona pode usar em qualquer turma;
/// a instrutora só nas aulas dela.
pub async fn criar_turma(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<BulkTurmaBody>,
) -> ApiResult<Json<Value>> {
    if user.is_aluno() {
        return Err(crate::errors::ApiError::Forbidden(
            "Alunos não registram evolução".into(),
        ));
    }
    let source: Option<(
        i64,
        Option<i64>,
        chrono::NaiveDate,
        chrono::NaiveTime,
        i64,
        i64,
        i64,
    )> = sqlx::query_as(
        r#"SELECT a.id, a.atribuicao_id, a.data_aula, a.horario_inicio,
                  a.instrutora_id, p.estudio_id, mp.aluno_id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE a.id = $1"#,
    )
    .bind(body.aula_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let Some((_aula_id, atribuicao_id, data_aula, horario_inicio, instrutora_id, estudio_id, _aluno_id)) = source else {
        return Err(crate::errors::ApiError::NotFound("Aula não encontrada".into()));
    };
    if user.is_owner() {
        user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    } else if user.is_instrutora() {
        if instrutora_id != user.user_id {
            return Err(crate::errors::ApiError::Forbidden(
                "Você só pode aplicar na sua própria turma.".into(),
            ));
        }
    } else {
        return Err(crate::errors::ApiError::Forbidden(
            "Sem permissão para aplicar evolução em turma.".into(),
        ));
    }

    let Some(atribuicao_id) = atribuicao_id else {
        return Err(crate::errors::ApiError::BadRequest(
            "Aula sem atribuição não pode ser aplicada em turma.".into(),
        ));
    };

    let peers: Vec<(i64, i64)> = sqlx::query_as(
        r#"SELECT a.id, mp.id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE a.atribuicao_id = $1
             AND a.data_aula = $2
             AND a.horario_inicio = $3
             AND a.status IN ('finalizada','nao_compareceu')
             AND NOT EXISTS (
               SELECT 1 FROM evolucao e
               WHERE e.aluno_id = mp.aluno_id AND e.data_sessao = a.data_aula
             )
           ORDER BY mp.id"#,
    )
    .bind(atribuicao_id)
    .bind(data_aula)
    .bind(horario_inicio)
    .fetch_all(&state.pool.inner)
    .await?;

    if peers.is_empty() {
        return Err(crate::errors::ApiError::Conflict(
            "Nenhum aluno pendente nessa turma.".into(),
        ));
    }

    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    let mut criadas = Vec::new();
    let mut erros = Vec::new();
    for (peer_aula_id, mp_id) in peers {
        let aluno_id: Option<i64> = sqlx::query_scalar(
            "SELECT aluno_id FROM matricula_plano WHERE id = $1",
        )
        .bind(mp_id)
        .fetch_optional(&state.pool.inner)
        .await?;
        let Some(aluno_id) = aluno_id else {
            erros.push(format!("aula {peer_aula_id}: matrícula sem aluno"));
            continue;
        };
        let input = services::evolucao_service::CreateEvolucao {
            aluno_id,
            matricula_plano_id: mp_id,
            estudio_id,
            registrado_por_id: user.user_id,
            data_sessao: Some(data_aula),
            dor_chegada_tem: body.dor_chegada_tem.unwrap_or(false),
            dor_chegada_escala: body.dor_chegada_escala,
            dor_saida_tem: body.dor_saida_tem.unwrap_or(false),
            dor_saida_escala: body.dor_saida_escala,
            power_house: body.power_house.clone(),
            observacoes: body.observacoes.clone(),
            mapa_corporal: body.mapa_corporal.clone(),
        };
        match svc.create(input).await {
            Ok(e) => criadas.push(serde_json::json!({
                "aula_id": peer_aula_id,
                "aluno_id": aluno_id,
                "evolucao_id": e.id,
            })),
            Err(err) => erros.push(format!("aula {peer_aula_id}: {err}")),
        }
    }

    Ok(Json(json!({
        "ok": erros.is_empty(),
        "criadas": criadas,
        "total": criadas.len(),
        "erros": erros,
    })))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    // RBAC: só a dona do estúdio ou instrutora da mesma escola pode deletar.
    // (Mantém a regra de negócio: instrutora só vê/altera alunos da própria escola.)
    let row: Option<(i64, i64)> = sqlx::query_as(
        "SELECT aluno_id, estudio_id FROM evolucao WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await
    .map_err(crate::errors::ApiError::from)?;
    let Some((aluno_id, estudio_id)) = row else {
        return Err(crate::errors::ApiError::NotFound(format!(
            "Evolução {} não encontrada",
            id
        )));
    };
    if user.is_owner() {
        user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    } else if user.is_instrutora() {
        // Vínculo instrutora↔estúdio é `estudio_instrutora` (NÃO `atribuicao_instrutora`,
        // que é instrutora↔horário).
        let pode: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
        )
        .bind(user.user_id)
        .bind(estudio_id)
        .fetch_one(&state.pool.inner)
        .await
        .map_err(crate::errors::ApiError::from)?;
        if !pode {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutora não pertence a este estúdio".into(),
            ));
        }
    } else {
        return Err(crate::errors::ApiError::Forbidden(
            "Sem permissão para excluir evolução".into(),
        ));
    }
    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    svc.delete(id).await.map_err(crate::errors::ApiError::from)?;
    tracing::info!("[EVOL] delete id={id} aluno={aluno_id} estudio={estudio_id} por user={}", user.user_id);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct PatchBody {
    pub data_sessao: Option<chrono::NaiveDate>,
    pub dor_chegada_tem: Option<bool>,
    pub dor_chegada_escala: Option<Option<i16>>,
    pub dor_saida_tem: Option<bool>,
    pub dor_saida_escala: Option<Option<i16>>,
    pub power_house: Option<Option<String>>,
    pub observacoes: Option<Option<String>>,
    pub mapa_corporal: Option<Value>,
}

pub async fn patch(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<PatchBody>,
) -> ApiResult<Json<serde_json::Value>> {
    // RBAC idêntico ao delete.
    let estudio_id: Option<i64> = sqlx::query_scalar(
        "SELECT estudio_id FROM evolucao WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await
    .map_err(crate::errors::ApiError::from)?;
    let Some(estudio_id) = estudio_id else {
        return Err(crate::errors::ApiError::NotFound(format!(
            "Evolução {} não encontrada",
            id
        )));
    };
    if user.is_owner() {
        user.require_owns_estudio(&state.pool.inner, estudio_id).await?;
    } else if user.is_instrutora() {
        // Vínculo instrutora↔estúdio é `estudio_instrutora` (NÃO `atribuicao_instrutora`,
        // que é instrutora↔horário).
        let pode: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
        )
        .bind(user.user_id)
        .bind(estudio_id)
        .fetch_one(&state.pool.inner)
        .await
        .map_err(crate::errors::ApiError::from)?;
        if !pode {
            return Err(crate::errors::ApiError::Forbidden(
                "Instrutora não pertence a este estúdio".into(),
            ));
        }
    } else {
        return Err(crate::errors::ApiError::Forbidden(
            "Sem permissão para editar evolução".into(),
        ));
    }

    let svc = services::evolucao_service::EvolucaoServiceImpl::new(state.pool.clone(), state.cache.clone());
    let updated = svc
        .update(
            id,
            body.data_sessao,
            body.dor_chegada_tem,
            body.dor_chegada_escala,
            body.dor_saida_tem,
            body.dor_saida_escala,
            body.power_house,
            body.observacoes,
            body.mapa_corporal,
        )
        .await
        .map_err(crate::errors::ApiError::from)?;
    tracing::info!("[EVOL] patch id={id} estudio={estudio_id} por user={}", user.user_id);
    Ok(Json(serde_json::json!(updated)))
}

/// GET /api/evolucoes/schema — retorna o schema do mapa corporal
/// (8 partes × 3 flags) para o frontend renderizar o formulário.
pub async fn schema() -> Json<Value> {
    Json(serde_json::json!({
        "mapa_corporal": services::evolucao_service::mapa_corporal_schema(),
        "power_house": ["otimo", "bom", "ruim"],
    }))
}
