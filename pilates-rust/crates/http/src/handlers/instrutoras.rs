//! Handlers de Instrutoras — CRUD + agenda_completa (DTO denormalizado).

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{Datelike, Utc};
use db::repos::{Repository, usuario_repo::UsuarioRepo};
use serde::Deserialize;

use crate::{
    dto::{usuario_to_dto, dia_nome_int},
    errors::ApiResult,
    state::AppState,
};
use db::repos::Repository as _;

#[derive(Debug, serde::Deserialize)]
pub struct InstrutoraListQuery {
    pub estudio_id: Option<i64>,
    pub estudio: Option<i64>,
}

pub async fn list(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<InstrutoraListQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy obrigatória: query OU estúdio do usuário. Nunca todas.
    let eid = match q.estudio_id.or(q.estudio).or(user.estudio_atual(&state.pool.inner).await) {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };
    let all = sqlx::query_as::<_, db::schema::DbUsuario>(
        "SELECT u.* FROM usuario u \
         JOIN estudio_instrutora ei ON ei.instrutora_id = u.id \
         WHERE u.tipo = 'instrutora' AND u.is_active = TRUE AND ei.estudio_id = $1 \
         ORDER BY u.first_name, u.last_name",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;

    // Alunos ÚNICOS + horários (atribuições) por instrutora.
    // Escopado por estúdio: a JOIN garante que só conta horários/alunos do
    // estúdio selecionado (evita vazar dados entre estúdios).
    let counts: Vec<(i64, i64, i64)> = sqlx::query_as(
        r#"SELECT ai.instrutora_id,
                  COUNT(DISTINCT mp.aluno_id) AS total_alunos,
                  COUNT(DISTINCT ai.id)        AS total_horarios
           FROM atribuicao_instrutora ai
           JOIN estudio_instrutora ei ON ei.instrutora_id = ai.instrutora_id
                                       AND ei.estudio_id = $1
           LEFT JOIN matricula m ON m.atribuicao_id = ai.id
           LEFT JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
                                         AND mp.status = 'ativo'
           GROUP BY ai.instrutora_id"#,
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();
    let count_map: std::collections::HashMap<i64, (i64, i64)> =
        counts.into_iter().map(|(id, a, h)| (id, (a, h))).collect();

    let list: Vec<_> = all
        .iter()
        .map(|u| {
            let mut dto = usuario_to_dto(u);
            let (alunos, horarios) = count_map.get(&u.id).copied().unwrap_or((0, 0));
            if let Some(obj) = dto.as_object_mut() {
                obj.insert("total_alunos".into(), serde_json::json!(alunos));
                obj.insert("total_horarios".into(), serde_json::json!(horarios));
            }
            dto
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

pub async fn retrieve(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = UsuarioRepo::new(state.pool.inner.clone());
    let u = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Instrutora {} não encontrada", id),
    ))?;
    let mut dto = usuario_to_dto(&u);
    // Acrescenta estudio (se houver) — denormalizado
    let estudo_opt: Option<(i64, String, Option<String>)> = sqlx::query_as(
        r#"SELECT e.id, e.nome, e.logo FROM estudio e
           JOIN estudio_instrutora ei ON ei.estudio_id = e.id
           WHERE ei.instrutora_id = $1 LIMIT 1"#,
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    if let Some((eid, enome, elogo)) = estudo_opt {
        let m = dto.as_object_mut().unwrap();
        m.insert("estudio".into(), serde_json::json!(eid));
        m.insert("estudio_nome".into(), serde_json::json!(enome));
        m.insert("estudio_logo_url".into(), serde_json::json!(elogo));
    }
    Ok(Json(dto))
}

#[derive(Debug, Deserialize)]
pub struct InstrutoraCreate {
    pub estudio_id: Option<i64>,
    pub first_name: String,
    pub last_name: Option<String>,
    pub email: String,
    pub cpf_cnpj: Option<String>,
    pub password: String,
}

/// Cria instrutora + vincula EstudioInstrutora + agenda email de ativação.
pub async fn create(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Json(body): Json<InstrutoraCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_owner()?;
    // Tenancy: SEMPRE vincula ao estúdio da dona autenticada (nunca "primeiro estúdio").
    // Se o body mandar estudio_id, valida que a dona é dona dele.
    let estudio_id = match body.estudio_id {
        Some(eid) => {
            user.require_owns_estudio(&state.pool.inner, eid).await?;
            eid
        }
        None => sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
            .bind(user.user_id)
            .fetch_optional(&state.pool.inner)
            .await?
            .ok_or_else(|| {
                crate::errors::ApiError::BadRequest("Estúdio da dona não encontrado".into())
            })?,
    };

    let (id, token) = services::usuario_service::UsuarioService::create_instrutora(
        &state.pool,
        estudio_id,
        body.first_name.clone(),
        body.last_name.clone().unwrap_or_default(),
        &body.email,
        body.cpf_cnpj.as_deref(),
        &body.password,
    )
    .await?;

    // Envia email de ativação (login + senha provisória + link). Fire-and-forget:
    // uma falha de SMTP não deve derrubar a criação da instrutora.
    {
        let email = state.email.clone();
        let to = body.email.clone();
        let nome = body.first_name.clone();
        let senha = body.password.clone();
        let link = format!("{}/api/confirm-email/{}/{}/", email.base_url(), id, token);
        tokio::spawn(async move {
            if let Err(e) = email.send_activation(&to, &nome, &to, &senha, &link).await {
                tracing::error!("Falha ao enviar email de ativação (instrutora {id}): {e}");
            }
        });
    }

    let repo = UsuarioRepo::new(state.pool.inner.clone());
    let u = repo.find(id).await?.ok_or_else(|| {
        crate::errors::ApiError::NotFound(format!("Instrutora {} não encontrada pós-criação", id))
    })?;
    Ok((StatusCode::CREATED, Json(usuario_to_dto(&u))))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    user.require_owner()?;
    // Tenancy: a instrutora precisa estar vinculada ao estúdio da dona.
    let vinculada: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM estudio_instrutora ei \
         JOIN estudio e ON e.id = ei.estudio_id \
         WHERE ei.instrutora_id = $1 AND e.owner_id = $2)",
    )
    .bind(id)
    .bind(user.user_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(false);
    if !vinculada {
        return Err(crate::errors::ApiError::Forbidden(
            "Esta instrutora não pertence ao seu estúdio".into(),
        ));
    }
    // Exclusão é SOFT DELETE para preservar auditoria/histórico do aluno.
    // A instrutora some das listas/agenda, mas aula_ministrada, evolução,
    // pagamentos e vínculos históricos permanecem intactos.
    let res = sqlx::query(
        "UPDATE usuario SET is_active = FALSE WHERE id = $1 AND tipo = 'instrutora'",
    )
    .bind(id)
    .execute(&state.pool.inner)
    .await?;
    if res.rows_affected() == 0 {
        return Err(crate::errors::ApiError::NotFound(
            "Instrutora não encontrada".into(),
        ));
    }
    tracing::info!("[INSTRUTORA] soft delete id={} por owner={}", id, user.user_id);
    Ok(StatusCode::NO_CONTENT)
}

/// GET /instrutoras/{id}/agenda_completa/
/// JSON aninhado compatível com InstrutoraDetalhadaSerializer.get_agenda.
pub async fn agenda_completa(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = UsuarioRepo::new(state.pool.inner.clone());
    let instrutora = repo.find(id).await?.ok_or(crate::errors::ApiError::NotFound(
        format!("Instrutora {} não encontrada", id),
    ))?;

    let estudio_logo: Option<String> = sqlx::query_scalar(
        r#"SELECT e.logo FROM estudio e
           JOIN estudio_instrutora ei ON ei.estudio_id = e.id
           WHERE ei.instrutora_id = $1 LIMIT 1"#,
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten()
    .flatten();

    let dias: Vec<(i64, i16, bool)> = sqlx::query_as(
        r#"SELECT DISTINCT d.id, d.dia_semana, d.ativo
           FROM dia_disponivel d
           JOIN horario_disponivel h ON h.dia_id = d.id
           JOIN atribuicao_instrutora ai ON ai.horario_id = h.id
           WHERE ai.instrutora_id = $1
           ORDER BY d.dia_semana"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await?;

    let mut agenda = Vec::with_capacity(dias.len());
    let mut total_horarios = 0i64;
    let mut total_alunos = 0i64;
    let mut aluno_ids_unicos = std::collections::HashSet::new();
    let mut total_vagas = 0i64;
    let mut total_ocupadas = 0i64;

    for (dia_id, dia_semana, ativo) in dias {
        let horarios: Vec<(i64, chrono::NaiveTime, chrono::NaiveTime, i32)> = sqlx::query_as(
            r#"SELECT h.id, h.inicio, h.fim, h.capacidade_por_instrutora
               FROM horario_disponivel h
               JOIN atribuicao_instrutora ai ON ai.horario_id = h.id
               WHERE ai.instrutora_id = $1 AND h.dia_id = $2
               ORDER BY h.inicio"#,
        )
        .bind(id)
        .bind(dia_id)
        .fetch_all(&state.pool.inner)
        .await?;

        let mut horarios_json = Vec::new();
        for (h_id, inicio, fim, cap) in horarios {
            let atribuicao_id: Option<i64> = sqlx::query_scalar(
                "SELECT id FROM atribuicao_instrutora WHERE horario_id = $1 AND instrutora_id = $2",
            )
            .bind(h_id)
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await
            .ok()
            .flatten();

            let atribuicao_id = atribuicao_id.unwrap_or(0);

            let alunos: Vec<(i64,)> = sqlx::query_as(
                r#"SELECT mp.id FROM matricula m
                   JOIN matricula_plano mp ON m.matricula_plano_id = mp.id
                   WHERE m.atribuicao_id = $1 AND mp.status = 'ativo'"#,
            )
            .bind(atribuicao_id)
            .fetch_all(&state.pool.inner)
            .await?;
            let vagas_ocupadas = alunos.len() as i64;
            let vagas_disponiveis = (cap as i64 - vagas_ocupadas).max(0);

            total_horarios += 1;
            total_vagas += cap as i64;
            total_ocupadas += vagas_ocupadas;

            let mut alunos_matriculados = Vec::new();
            for (mp_id,) in &alunos {
                // Tuple ALINHADO com as 13 colunas do SELECT (bug antigo: tinha
                // um tipo a mais e tipos errados → query falhava e alunos sumiam).
                let aluno_row: Option<(
                    i64,                         // 0 u.id
                    String,                      // 1 u.first_name
                    Option<String>,              // 2 u.last_name
                    Option<String>,              // 3 u.email
                    Option<String>,              // 4 u.foto_perfil
                    Option<String>,              // 5 mp.status
                    String,                      // 6 p.nome
                    Option<String>,              // 7 p.tipo
                    rust_decimal::Decimal,       // 8 p.valor_total
                    Option<i32>,                 // 9 mp.aulas_restantes
                    rust_decimal::Decimal,       // 10 mp.valor_pago
                    chrono::NaiveDate,           // 11 mp.data_inicio
                    Option<chrono::NaiveDate>,   // 12 mp.data_fim
                )> = sqlx::query_as(
                    r#"SELECT u.id, u.first_name, u.last_name, u.email, u.foto_perfil,
                              mp.status, p.nome, p.tipo, p.valor_total, mp.aulas_restantes,
                              mp.valor_pago, mp.data_inicio, mp.data_fim
                       FROM matricula_plano mp
                       JOIN usuario u ON u.id = mp.aluno_id
                       JOIN plano p ON p.id = mp.plano_id
                       WHERE mp.id = $1"#,
                )
                .bind(mp_id)
                .fetch_optional(&state.pool.inner)
                .await
                .ok()
                .flatten();
                if let Some(row) = aluno_row {
                    aluno_ids_unicos.insert(row.0);
                    alunos_matriculados.push(serde_json::json!({
                        "id": row.0,
                        "first_name": row.1,
                        "last_name": row.2,
                        "email": row.3,
                        "foto_perfil_url": row.4,
                        "matricula_id": mp_id,
                        "matricula_plano_id": mp_id,
                        "plano_id": 0,
                        "plano_nome": row.6,
                        "plano_tipo": row.7,
                        "plano_valor": row.8,
                        "valor_pago": row.10,
                        "aulas_restantes": row.9,
                        "status": row.5,
                        "observacoes": "",
                        "data_inicio": row.11.to_string(),
                        "data_fim": row.12.map(|d| d.to_string()),
                    }));
                }
            }

            horarios_json.push(serde_json::json!({
                "id": h_id,
                "dia": dia_id,
                "inicio": inicio.to_string(),
                "fim": fim.to_string(),
                "horario_str": format!("{} - {}", inicio, fim),
                "duracao_minutos": chrono::NaiveTime::from_hms_opt(0,0,0)
                    .and_then(|ini| (fim - ini).num_minutes().into())
                    .unwrap_or(60), // dummy — fim é NaiveTime
                "capacidade_por_instrutora": cap,
                "atribuicao_id": atribuicao_id,
                "vagas_ocupadas": vagas_ocupadas,
                "vagas_disponiveis": vagas_disponiveis,
                "alunos_matriculados": alunos_matriculados,
            }));
        }

        agenda.push(serde_json::json!({
            "id": dia_id,
            "dia_semana": dia_semana,
            "dia_nome": dia_nome_int(dia_semana),
            "ativo": ativo,
            "total_horarios": horarios_json.len(),
            "horarios": horarios_json,
        }));
    }

    total_alunos = aluno_ids_unicos.len() as i64;

    // Aulas pontuais (substituição/reposição) que NÃO fazem parte da grade fixa.
    // Ex.: Priscila cobriu Clarice só no dia 04/11; essa turma precisa aparecer
    // na agenda dela naquele dia, com os alunos daquela aula, para finalizar.
    let extras_rows: Vec<(
        chrono::NaiveDate,
        chrono::NaiveTime,
        chrono::NaiveTime,
        Option<i64>,
        i64,
        i64,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
        Option<i64>,
        Option<i64>,
    )> = sqlx::query_as(
        r#"SELECT a.data_aula, a.horario_inicio, a.horario_fim, a.atribuicao_id,
                  mp.id, u.id, u.first_name, u.last_name, u.email, u.foto_perfil,
                  a.status, a.substituicao_de_instrutora_id, a.reposicao_de_id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN usuario u ON u.id = mp.aluno_id
           WHERE a.instrutora_id = $1
             AND (a.substituicao_de_instrutora_id IS NOT NULL OR a.reposicao_de_id IS NOT NULL)
             AND a.data_aula BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 60
           ORDER BY a.data_aula, a.horario_inicio"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    let mut extras_map: std::collections::BTreeMap<String, serde_json::Value> =
        std::collections::BTreeMap::new();
    for (data, inicio, fim, atribuicao_id, mp_id, aluno_id, first, last, email, foto, status, substituiu, reposicao) in extras_rows {
        let key = format!("{}|{}|{}|{}", data, inicio, fim, atribuicao_id.unwrap_or(0));
        let entry = extras_map.entry(key).or_insert_with(|| {
            serde_json::json!({
                "id": format!("extra-{}-{}-{}", data, inicio, atribuicao_id.unwrap_or(0)),
                "data": data.to_string(),
                "dia_semana": data.weekday().num_days_from_monday(),
                "inicio": inicio.to_string(),
                "fim": fim.to_string(),
                "horario_str": format!("{} - {}", inicio, fim),
                "atribuicao_id": atribuicao_id.unwrap_or(0),
                "extra": true,
                "substituicao": substituiu.is_some(),
                "reposicao": reposicao.is_some(),
                "alunos_matriculados": [],
            })
        });
        if let Some(arr) = entry["alunos_matriculados"].as_array_mut() {
            arr.push(serde_json::json!({
                "id": aluno_id,
                "first_name": first,
                "last_name": last,
                "email": email,
                "foto_perfil_url": foto,
                "matricula_plano_id": mp_id,
                "matricula_id": mp_id,
                "status": status,
            }));
        }
    }
    // Alunos matriculados na grade da instrutora original também entram na
    // substituição, mesmo que ainda não tenham uma linha em aula_ministrada.
    // Assim, alunos adicionados depois do aceite aparecem na agenda da substituta.
    let sub_roster: Vec<(
        chrono::NaiveDate,
        Option<chrono::NaiveTime>,
        Option<chrono::NaiveTime>,
        i64,
        chrono::NaiveTime,
        chrono::NaiveTime,
        i64,
        i64,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT s.data, s.horario_inicio, s.horario_fim, ai.id, h.inicio, h.fim,
                  mp.id, u.id, u.first_name, u.last_name, u.email, u.foto_perfil
           FROM substituicao s
           JOIN atribuicao_instrutora ai ON ai.instrutora_id = s.instrutora_origem_id
           JOIN horario_disponivel h ON h.id = ai.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           JOIN matricula m ON m.atribuicao_id = ai.id
           JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
           JOIN usuario u ON u.id = mp.aluno_id
           WHERE s.instrutora_substituta_id = $1 AND s.status = 'aceita'
             AND s.data BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 60
             AND d.dia_semana = (EXTRACT(ISODOW FROM s.data)::int - 1)
             AND (s.horario_inicio IS NULL OR h.inicio = s.horario_inicio)
             AND mp.status = 'ativo'
             AND mp.data_inicio <= s.data AND mp.data_fim >= s.data
           ORDER BY s.data, h.inicio"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    for (data, _sub_ini, _sub_fim, atribuicao_id, inicio, fim, mp_id, aluno_id, first, last, email, foto) in sub_roster {
        let key = format!("{}|{}|{}|{}", data, inicio, fim, atribuicao_id);
        let entry = extras_map.entry(key).or_insert_with(|| {
            serde_json::json!({
                "id": format!("extra-{}-{}-{}", data, inicio, atribuicao_id),
                "data": data.to_string(),
                "dia_semana": data.weekday().num_days_from_monday(),
                "inicio": inicio.to_string(),
                "fim": fim.to_string(),
                "horario_str": format!("{} - {}", inicio, fim),
                "atribuicao_id": atribuicao_id,
                "extra": true,
                "substituicao": true,
                "reposicao": false,
                "alunos_matriculados": [],
            })
        });
        let already = entry["alunos_matriculados"]
            .as_array()
            .map(|a| a.iter().any(|x| x["id"].as_i64() == Some(aluno_id)))
            .unwrap_or(false);
        if !already {
            if let Some(arr) = entry["alunos_matriculados"].as_array_mut() {
                arr.push(serde_json::json!({
                    "id": aluno_id,
                    "first_name": first,
                    "last_name": last,
                    "email": email,
                    "foto_perfil_url": foto,
                    "matricula_plano_id": mp_id,
                    "matricula_id": mp_id,
                    "status": "aguardando",
                }));
            }
        }
    }

    let aulas_extras: Vec<_> = extras_map.into_values().collect();

    // Aulas da grade da própria instrutora que foram cedidas para outra
    // (substituição aceita). O frontend usa isso para pintar de vermelho e
    // bloquear alteração de status na agenda da origem.
    let aulas_cedidas: Vec<(
        chrono::NaiveDate,
        Option<chrono::NaiveTime>,
        Option<chrono::NaiveTime>,
        Option<i64>,
    )> = sqlx::query_as(
        r#"SELECT s.data, s.horario_inicio, s.horario_fim, ai.id
           FROM substituicao s
           LEFT JOIN atribuicao_instrutora ai
             ON ai.instrutora_id = s.instrutora_origem_id
           LEFT JOIN horario_disponivel h ON h.id = ai.horario_id
           WHERE s.instrutora_origem_id = $1 AND s.status = 'aceita'
             AND s.data BETWEEN CURRENT_DATE - 7 AND CURRENT_DATE + 60
             AND (s.horario_inicio IS NULL OR h.inicio = s.horario_inicio)
           ORDER BY s.data"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();
    let aulas_cedidas: Vec<_> = aulas_cedidas
        .into_iter()
        .map(|(data, ini, fim, atribuicao_id)| {
            serde_json::json!({
                "data": data.to_string(),
                "horario_inicio": ini.map(|h| h.to_string()),
                "horario_fim": fim.map(|h| h.to_string()),
                "atribuicao_id": atribuicao_id,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "id": id,
        "first_name": instrutora.first_name,
        "last_name": instrutora.last_name,
        "email": instrutora.email,
        "tipo": instrutora.tipo,
        "foto_perfil_url": instrutora.foto_perfil,
        "cpf_cnpj": instrutora.cpf_cnpj,
        "agenda": agenda,
        "aulas_extras": aulas_extras,
        "aulas_cedidas": aulas_cedidas,
        "estatisticas": {
            "total_horarios": total_horarios,
            "total_alunos": total_alunos,
            "total_vagas": total_vagas,
            "total_vagas_ocupadas": total_ocupadas,
            "total_vagas_disponiveis": (total_vagas - total_ocupadas).max(0),
        },
        "estudio": instrutora.estudio_id,
        "estudio_nome": "",
        "estudio_logo_url": estudio_logo,
    })))
}

/// GET /instrutoras/{id}/alunos/
pub async fn alunos(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let alunos: Vec<(i64, String, String, String, Option<String>)> = sqlx::query_as(
        r#"SELECT DISTINCT u.id, u.email, u.first_name, u.last_name, u.foto_perfil
           FROM usuario u
           JOIN matricula m ON m.aluno_id = u.id
           JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
           WHERE ai.instrutora_id = $1 AND u.tipo = 'aluno'"#,
    )
    .bind(id)
    .fetch_all(&state.pool.inner)
    .await?;
    let list: Vec<_> = alunos
        .into_iter()
        .map(|(id, email, first, last, foto)| {
            serde_json::json!({
                "id": id,
                "email": email,
                "first_name": first,
                "last_name": last,
                "foto_perfil_url": foto,
                "nome": format!("{} {}", first, last).trim(),
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

/// GET /api/instrutoras/meu-resumo — resumo da instrutora autenticada:
/// aulas previstas (semana/mês, da grade) e aulas dadas (semana/mês, finalizadas).
pub async fn meu_resumo(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let pool = &state.pool.inner;
    let iid = user.user_id;

    // Alunos previstos por dia_semana (matrículas ativas nas atribuições dela).
    let por_dia: Vec<(i16, i64)> = sqlx::query_as(
        r#"SELECT d.dia_semana, COUNT(*)::bigint
           FROM atribuicao_instrutora ai
           JOIN horario_disponivel h ON h.id = ai.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           JOIN matricula m ON m.atribuicao_id = ai.id
           JOIN matricula_plano mp ON mp.id = m.matricula_plano_id AND mp.status = 'ativo'
           WHERE ai.instrutora_id = $1
           GROUP BY d.dia_semana"#,
    )
    .bind(iid)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let previstas_semana: i64 = por_dia.iter().map(|(_, n)| *n).sum();
    let hoje = (Utc::now() - chrono::Duration::hours(3)).date_naive();
    let previstas_mes: i64 = por_dia
        .iter()
        .map(|(ds, n)| n * ocorrencias_no_mes(hoje, *ds))
        .sum();

    let (dadas_semana, dadas_mes): (i64, i64) = sqlx::query_as(
        r#"SELECT
             COUNT(*) FILTER (WHERE date_trunc('week', data_aula) = date_trunc('week', CURRENT_DATE)),
             COUNT(*) FILTER (WHERE date_trunc('month', data_aula) = date_trunc('month', CURRENT_DATE))
           FROM aula_ministrada
           WHERE instrutora_id = $1 AND status = 'finalizada'"#,
    )
    .bind(iid)
    .fetch_optional(pool)
    .await?
    .unwrap_or((0, 0));

    Ok(Json(serde_json::json!({
        "previstas_semana": previstas_semana,
        "previstas_mes": previstas_mes,
        "dadas_semana": dadas_semana,
        "dadas_mes": dadas_mes,
    })))
}

/// Quantas vezes um `dia_semana` (0=Seg..6=Dom) ocorre no mês de `hoje`.
fn ocorrencias_no_mes(hoje: chrono::NaiveDate, dia_semana: i16) -> i64 {
    use chrono::Datelike;
    let (ano, mes) = (hoje.year(), hoje.month());
    let mut count = 0i64;
    let mut d = chrono::NaiveDate::from_ymd_opt(ano, mes, 1).unwrap();
    while d.month() == mes {
        if d.weekday().num_days_from_monday() as i16 == dia_semana {
            count += 1;
        }
        d = d.succ_opt().unwrap();
    }
    count
}
