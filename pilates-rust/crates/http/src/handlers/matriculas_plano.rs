//! Handlers de MatriculaPlano — CRUD com DTOs denormalizados.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{Months, NaiveDate};
use pilates_core::domain::status::StatusMatricula;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{
    dto::{dec_to_str, matricula_plano_to_dto},
    errors::ApiResult,
    state::AppState,
};
use db::repos::Repository as _;

#[derive(Debug, Deserialize)]
pub struct MatriculaListQuery {
    pub aluno: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<MatriculaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    // Por aluno (painel) OU por estúdio (query/derivado). Nunca de todos.
    let mps = if let Some(aluno) = q.aluno {
        repo.list_by_aluno(aluno).await?
    } else {
        match q.estudio.or(user.estudio_atual(&state.pool.inner).await) {
            Some(est) => repo.list_by_estudio(est).await?,
            None => return Ok(Json(serde_json::json!([]))),
        }
    };
    let mut dtos = Vec::with_capacity(mps.len());
    for mp in mps {
        let dto = denormalize(&state, &mp).await;
        dtos.push(dto);
    }
    Ok(Json(serde_json::json!(dtos)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    let mp = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("MatrículaPlano {} não encontrada", id),
    ))?;
    Ok(Json(denormalize(&state, &mp).await))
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
    user: crate::extractors::AuthUser,
    Json(body): Json<MatriculaPlanoCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    let plano_repo = db::repos::plano_repo::PlanoRepo::new(state.pool.inner.clone());
    let plano = plano_repo.find(body.plano).await?.ok_or(
        crate::errors::ApiError::NotFound(format!("Plano {} não encontrado", body.plano)),
    )?;

    // RBAC: aluno nunca matricula; instrutora só se a dona liberou (pode_matricular).
    if user.is_aluno() {
        return Err(crate::errors::ApiError::Forbidden(
            "Alunos não podem criar matrículas".into(),
        ));
    }
    // TENANCY: o aluno tem que ser do MESMO estúdio do plano.
    let est_aluno: Option<i64> =
        sqlx::query_scalar::<_, Option<i64>>("SELECT estudio_id FROM usuario WHERE id = $1")
            .bind(body.aluno)
            .fetch_optional(&state.pool.inner)
            .await?
            .flatten();
    if let Some(ea) = est_aluno {
        if ea != plano.estudio_id {
            return Err(crate::errors::ApiError::BadRequest(
                "O aluno é de outro estúdio".into(),
            ));
        }
    }
    // Dona só matricula no PRÓPRIO estúdio.
    if user.is_owner() {
        user.require_owns_estudio(&state.pool.inner, plano.estudio_id).await?;
    }
    if user.is_instrutora() {
        let pode: bool = sqlx::query_scalar(
            "SELECT COALESCE(bool_or(pode_matricular), false) FROM estudio_instrutora \
             WHERE instrutora_id = $1 AND estudio_id = $2",
        )
        .bind(user.user_id)
        .bind(plano.estudio_id)
        .fetch_one(&state.pool.inner)
        .await
        .unwrap_or(false);
        if !pode {
            return Err(crate::errors::ApiError::Forbidden(
                "Você não tem permissão para realizar matrículas. Peça liberação à dona do estúdio."
                    .into(),
            ));
        }
    }

    // Regra: um aluno não pode ter 2 matrículas ATIVAS ao mesmo tempo.
    // Só bloqueia se a NOVA matrícula também for ativa (default = ativa).
    let nova_ativa = body
        .status
        .as_deref()
        .and_then(StatusMatricula::from_str)
        .unwrap_or(StatusMatricula::Ativo)
        == StatusMatricula::Ativo;
    if nova_ativa {
        let ja_ativa: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM matricula_plano WHERE aluno_id = $1 AND status = 'ativo')",
        )
        .bind(body.aluno)
        .fetch_one(&state.pool.inner)
        .await
        .unwrap_or(false);
        if ja_ativa {
            return Err(crate::errors::ApiError::Conflict(
                "Este aluno já possui uma matrícula ativa. Encerre a atual antes de criar outra."
                    .into(),
            ));
        }
    }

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
        plano_id: body.plano,
        data_inicio: body.data_inicio,
        data_fim,
        valor_pago: body.valor_pago,
        status: status.as_str().to_string(),
        aulas_restantes,
        observacoes: body.observacoes,
        criado_em: agora,
        atualizado_em: agora,
    };
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    let created = repo.create(&m).await?;
    Ok((StatusCode::CREATED, Json(denormalize(&state, &created).await)))
}

#[derive(Debug, Deserialize)]
pub struct MatriculaPlanoPatch {
    pub status: Option<String>,
    pub observacoes: Option<String>,
}

pub async fn patch(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<MatriculaPlanoPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("MatrículaPlano {} não encontrada", id),
    ))?;
    // Tenancy: matrícula → plano → estúdio da dona.
    let eid: i64 = sqlx::query_scalar("SELECT estudio_id FROM plano WHERE id = $1")
        .bind(atual.plano_id)
        .fetch_one(&state.pool.inner)
        .await?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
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
    Ok(Json(denormalize(&state, &updated).await))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    let atual = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("MatrículaPlano {} não encontrada", id),
    ))?;
    let eid: i64 = sqlx::query_scalar("SELECT estudio_id FROM plano WHERE id = $1")
        .bind(atual.plano_id)
        .fetch_one(&state.pool.inner)
        .await?;
    user.require_owns_estudio(&state.pool.inner, eid).await?;
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn ativas(
    State(state): State<AppState>,
    Query(q): Query<MatriculaListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = db::repos::matricula_plano_repo::MatriculaPlanoRepo::new(state.pool.inner.clone());
    let mps = if let Some(aluno) = q.aluno {
        repo.list_ativas_by_aluno(aluno).await?
    } else {
        return Err(crate::errors::ApiError::BadRequest(
            "aluno query param obrigatório".into(),
        ));
    };
    let mut dtos = Vec::with_capacity(mps.len());
    for mp in mps {
        dtos.push(denormalize(&state, &mp).await);
    }
    Ok(Json(serde_json::json!(dtos)))
}

#[derive(Debug, Deserialize)]
pub struct RenovarBody {
    pub valor_pago: Decimal,
    pub data_inicio: Option<NaiveDate>,
}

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

    sqlx::query(
        "UPDATE matricula_plano SET status='finalizado', atualizado_em=NOW() WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;

    let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
    let data_inicio = body.data_inicio.unwrap_or_else(|| {
        if antiga.data_fim >= hoje {
            antiga.data_fim + chrono::Duration::days(1)
        } else {
            hoje
        }
    });
    let periodicidade: String = sqlx::query_scalar("SELECT periodicidade FROM plano WHERE id=$1")
        .bind(antiga.plano_id)
        .fetch_one(&mut *tx)
        .await?;
    let data_fim = match periodicidade.as_str() {
        "diario" => data_inicio + chrono::Duration::days(1),
        "semanal" => data_inicio + chrono::Duration::days(7),
        "trimestral" => data_inicio + Months::new(3),
        "semestral" => data_inicio + Months::new(6),
        "anual" => data_inicio + Months::new(12),
        _ => data_inicio + Months::new(1),
    };
    let agora = chrono::Utc::now();
    let nova = db::schema::DbMatriculaPlano {
        id: 0,
        aluno_id: antiga.aluno_id,
        plano_id: antiga.plano_id,
        data_inicio,
        data_fim,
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
    Ok((StatusCode::CREATED, Json(denormalize(&state, &created).await)))
}

/// Denormaliza uma matrícula_plano: nome do aluno, do plano, aulas vinculadas, vigente.
async fn denormalize(state: &AppState, mp: &db::schema::DbMatriculaPlano) -> serde_json::Value {
    // Aluno (first, last, email, foto)
    let aluno: Option<(String, String, String, Option<String>)> = sqlx::query_as(
        "SELECT first_name, last_name, email, foto_perfil FROM usuario WHERE id = $1",
    )
    .bind(mp.aluno_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    let aluno_nome = aluno
        .as_ref()
        .map(|(f, l, _, _)| format!("{} {}", f, l).trim().to_string())
        .unwrap_or_default();
    let aluno_email = aluno.as_ref().map(|(_, _, e, _)| e.clone()).unwrap_or_default();
    let aluno_foto: Option<String> = aluno.as_ref().and_then(|(_, _, _, p)| p.clone());
    let aluno_foto_ref = aluno_foto.as_deref();

    // Plano (nome, tipo, valor)
    let plano: Option<(String, String, Decimal)> = sqlx::query_as(
        "SELECT nome, tipo, valor_total FROM plano WHERE id = $1",
    )
    .bind(mp.plano_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    let (plano_nome, plano_tipo, plano_valor) =
        plano.unwrap_or((String::new(), String::new(), Decimal::ZERO));

    // horarios_vinculados[]
    let horarios: Vec<(i64, i64, i64, i64, String, String)> = sqlx::query_as(
        r#"SELECT m.id, m.atribuicao_id, ai.horario_id, ai.instrutora_id,
                  u.first_name, h.inicio::text || ' - ' || h.fim::text
           FROM matricula m
           JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
           JOIN usuario u ON u.id = ai.instrutora_id
           JOIN horario_disponivel h ON h.id = ai.horario_id
           WHERE m.matricula_plano_id = $1"#,
    )
    .bind(mp.id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();
    let horarios_v: Vec<serde_json::Value> = horarios
        .into_iter()
        .map(|(mid, aid, hid, iid, inome, hstr)| {
            serde_json::json!({
                "id": mid,
                "atribuicao_id": aid,
                "horario_id": hid,
                "instrutora_id": iid,
                "instrutora_nome": inome,
                "horario_str": hstr,
            })
        })
        .collect();

    let hoje = chrono::Utc::now().date_naive();
    let vigente = mp.status == "ativo" && mp.data_inicio <= hoje && mp.data_fim >= hoje;

    // total_aulas_realizadas (count de AulaMinistrada com status=finalizada)
    let total_aulas: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM aula_ministrada WHERE matricula_plano_id = $1 AND status IN ('finalizada', 'nao_compareceu')",
    )
    .bind(mp.id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or((0,));

    matricula_plano_to_dto(
        mp,
        &aluno_nome,
        &aluno_email,
        aluno_foto_ref,
        &plano_nome,
        &plano_tipo,
        plano_valor,
        horarios_v,
        vigente,
        total_aulas.0,
    )
}

// satisfazer compilador (import não usado após refactor)
#[allow(dead_code)]
fn _force_dec_to_str() {
    let _ = dec_to_str;
}
