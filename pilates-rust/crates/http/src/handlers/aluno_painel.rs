//! Painel do ALUNO (auto-atendimento) — RBAC: o próprio aluno ou a dona.
//!
//! - `GET  /api/alunos/{id}/painel`   → contrato vigente + grade semanal + próximas aulas.
//! - `POST /api/alunos/{id}/presenca` → aluno confirma presença ("vou") ou avisa ausência
//!   ("não vou"), com regra de reposição (limite/mês + antecedência) e push pra dona.

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{Datelike, Duration, NaiveDate, NaiveTime};
use rust_decimal::prelude::ToPrimitive;
use serde::Deserialize;
use std::collections::HashMap;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

/// Fuso do estúdio (Brasil, UTC-3) para comparar antecedência.
fn agora_brasil() -> chrono::NaiveDateTime {
    (chrono::Utc::now() - Duration::hours(3)).naive_utc()
}

/// RBAC: só o próprio aluno ou a dona acessam o painel de um aluno.
fn autorizar(user: &AuthUser, aluno_id: i64) -> Result<(), crate::errors::ApiError> {
    if user.is_owner() || (user.is_aluno() && user.user_id == aluno_id) {
        Ok(())
    } else {
        Err(crate::errors::ApiError::Forbidden(
            "Você não pode acessar o painel deste aluno".into(),
        ))
    }
}

#[derive(Debug, Deserialize)]
pub struct PainelQuery {
    /// Horizonte em dias para as próximas aulas (default 14).
    pub dias: Option<i64>,
}

pub async fn painel(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Query(q): Query<PainelQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let horizonte = q.dias.unwrap_or(14).clamp(1, 60);
    let pool = &state.pool.inner;

    // --- Contrato vigente ---
    let contrato: Option<(
        i64,                  // matricula_plano_id
        String,               // plano_nome
        String,               // plano_tipo
        rust_decimal::Decimal, // valor_pago
        NaiveDate,            // data_inicio
        NaiveDate,            // data_fim
        Option<i32>,          // aulas_restantes
        String,               // status
        i64,                  // estudio_id
        rust_decimal::Decimal, // valor_total do plano
        Option<i32>,          // vezes_por_semana
        Option<i32>,          // quantidade_aulas
        String,               // periodicidade
    )> = sqlx::query_as(
        r#"SELECT mp.id, p.nome, p.tipo, mp.valor_pago, mp.data_inicio, mp.data_fim,
                  mp.aulas_restantes, mp.status, p.estudio_id,
                  p.valor_total, p.vezes_por_semana, p.quantidade_aulas, p.periodicidade
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE mp.aluno_id = $1 AND mp.status = 'ativo'
           ORDER BY mp.data_fim DESC
           LIMIT 1"#,
    )
    .bind(aluno_id)
    .fetch_optional(pool)
    .await?;

    let estudio_id = contrato.as_ref().map(|c| c.8);

    // Asaas só aparece no painel do aluno se o estúdio escolheu cobrar pelo
    // Asaas E tem credencial ativa do próprio tenant.
    let asaas_ativo: bool = if let Some(eid) = estudio_id {
        sqlx::query_scalar(
            r#"SELECT EXISTS(
                 SELECT 1 FROM estudio e
                 JOIN asaas_credential c ON c.estudio_id = e.id
                 WHERE e.id = $1 AND e.billing_mode = 'asaas'
                   AND c.escopo = 'estudio' AND c.ativo = TRUE
               )"#,
        )
        .bind(eid)
        .fetch_one(pool)
        .await
        .unwrap_or(false)
    } else {
        false
    };

    // --- Regras do estúdio ---
    let (max_repo, antec_horas): (i32, i32) = if let Some(eid) = estudio_id {
        sqlx::query_as(
            "SELECT max_reposicoes_mes, antecedencia_reposicao_horas FROM estudio WHERE id = $1",
        )
        .bind(eid)
        .fetch_optional(pool)
        .await?
        .unwrap_or((2, 24))
    } else {
        (2, 24)
    };

    // --- Grade semanal (horários recorrentes do aluno) ---
    let grade_rows: Vec<(i16, NaiveTime, NaiveTime, i64, String, Option<String>, i64, i64)> =
        sqlx::query_as(
            r#"SELECT d.dia_semana, h.inicio, h.fim, ai.instrutora_id,
                      TRIM(u.first_name || ' ' || u.last_name) AS instrutora_nome,
                      u.foto_perfil, ai.id AS atribuicao_id, m.matricula_plano_id
               FROM matricula m
               JOIN atribuicao_instrutora ai ON ai.id = m.atribuicao_id
               JOIN horario_disponivel h ON h.id = ai.horario_id
               JOIN dia_disponivel d ON d.id = h.dia_id
               JOIN usuario u ON u.id = ai.instrutora_id
               WHERE m.aluno_id = $1
               ORDER BY d.dia_semana, h.inicio"#,
        )
        .bind(aluno_id)
        .fetch_all(pool)
        .await
        .unwrap_or_default();

    let grade_json: Vec<_> = grade_rows
        .iter()
        .map(|(ds, ini, fim, iid, inome, foto, aid, mpid)| {
            serde_json::json!({
                "dia_semana": ds,
                "dia_nome": crate::handlers::dias::dia_nome(*ds),
                "inicio": ini.to_string(),
                "fim": fim.to_string(),
                "instrutora_id": iid,
                "instrutora_nome": inome,
                "instrutora_foto": foto,
                "atribuicao_id": aid,
                "matricula_plano_id": mpid,
            })
        })
        .collect();

    // Instrutoras distintas do aluno (a partir da grade).
    let mut instrutoras: Vec<serde_json::Value> = Vec::new();
    let mut vistos: std::collections::HashSet<i64> = std::collections::HashSet::new();
    for (_ds, _i, _f, iid, inome, foto, _a, _m) in &grade_rows {
        if vistos.insert(*iid) {
            instrutoras.push(serde_json::json!({
                "id": iid, "nome": inome, "foto": foto,
            }));
        }
    }

    // --- Contrato vigente (enriquecido com aulas/semana, aulas/mês e instrutora) ---
    let contrato_json = contrato.as_ref().map(
        |(id, nome, tipo, valor, ini, fim, restantes, status, _eid, valor_total, vezes, qtd, periodicidade)| {
            // aulas/semana: usa a grade real; cai no plano se a grade estiver vazia.
            let aulas_semana = if !grade_rows.is_empty() {
                grade_rows.len() as i32
            } else {
                vezes.unwrap_or(0)
            };
            // aulas/mês: plano fixo ≈ semanas*4; rotativo usa quantidade_aulas.
            let aulas_mes = if tipo == "rotativo" {
                qtd.unwrap_or(0)
            } else {
                aulas_semana * 4
            };
            serde_json::json!({
                "matricula_plano_id": id,
                "plano_nome": nome,
                "plano_tipo": tipo,
                "periodicidade": periodicidade,
                "valor": valor.to_f64().unwrap_or(0.0),
                "valor_total": valor_total.to_f64().unwrap_or(0.0),
                "data_inicio": ini.to_string(),
                "data_fim": fim.to_string(),
                "aulas_restantes": restantes,
                "aulas_por_semana": aulas_semana,
                "aulas_por_mes": aulas_mes,
                "status": status,
                "instrutoras": instrutoras.clone(),
                "instrutora_principal": instrutoras.first().and_then(|i| i.get("nome").cloned()),
            })
        },
    );

    // --- Aulas já registradas no horizonte (pra saber status) ---
    let registradas: Vec<(NaiveDate, NaiveTime, i64, String, bool, bool, Option<i64>)> = sqlx::query_as(
        r#"SELECT a.data_aula, a.horario_inicio, a.id, a.status, a.presente, a.permite_reposicao,
                  a.reposicao_de_id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE mp.aluno_id = $1
             AND a.data_aula BETWEEN CURRENT_DATE AND CURRENT_DATE + $2"#,
    )
    .bind(aluno_id)
    .bind(horizonte as i32)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let mut mapa: HashMap<(NaiveDate, NaiveTime), (i64, String, bool, bool, Option<i64>)> = HashMap::new();
    for (data, ini, id, status, presente, repo, reposicao_de) in registradas {
        mapa.insert((data, ini), (id, status, presente, repo, reposicao_de));
    }

    // --- Gera as próximas aulas concretas a partir da grade ---
    let hoje = agora_brasil().date();
    let mut proximas: Vec<serde_json::Value> = Vec::new();
    for (ds, ini, fim, iid, inome, foto, aid, mpid) in &grade_rows {
        let alvo = *ds as i64; // 0=Segunda..6=Domingo
        for semana in 0..=(horizonte / 7 + 1) {
            let hoje_dow = hoje.weekday().num_days_from_monday() as i64;
            let delta = ((alvo - hoje_dow).rem_euclid(7)) + semana * 7;
            if delta > horizonte {
                break;
            }
            let data = hoje + Duration::days(delta);
            let reg = mapa.get(&(data, *ini));
            proximas.push(serde_json::json!({
                "data": data.to_string(),
                "dia_semana": ds,
                "dia_nome": crate::handlers::dias::dia_nome(*ds),
                "inicio": ini.to_string(),
                "fim": fim.to_string(),
                "instrutora_id": iid,
                "instrutora_nome": inome,
                "instrutora_foto": foto,
                "atribuicao_id": aid,
                "matricula_plano_id": mpid,
                "aula_id": reg.map(|r| r.0),
                "status": reg.map(|r| r.1.clone()).unwrap_or_else(|| "aguardando".into()),
                "presente": reg.map(|r| r.2).unwrap_or(false),
                "permite_reposicao": reg.map(|r| r.3).unwrap_or(false),
                "reposicao": reg.map(|r| r.4.is_some()).unwrap_or(false),
            }));
        }
    }
    proximas.sort_by(|a, b| {
        let ka = (a["data"].as_str().unwrap_or(""), a["inicio"].as_str().unwrap_or(""));
        let kb = (b["data"].as_str().unwrap_or(""), b["inicio"].as_str().unwrap_or(""));
        ka.cmp(&kb)
    });

    // --- Reposições usadas no mês corrente ---
    let usadas_mes: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE mp.aluno_id = $1 AND a.permite_reposicao = true
             AND date_trunc('month', a.data_aula) = date_trunc('month', CURRENT_DATE)"#,
    )
    .bind(aluno_id)
    .fetch_one(pool)
    .await
    .unwrap_or(0);

    // --- Resumo presenças x faltas (semana e mês). A marcação da instrutora tem
    //     precedência e já grava presente/status; contamos pelo estado atual da aula. ---
    const FALTA: &str = "a.status IN ('nao_compareceu','ausencia_justificada','ausencia_profissional')";
    let resumo_sql = format!(
        r#"SELECT
             COUNT(*) FILTER (WHERE a.presente = true AND date_trunc('week', a.data_aula) = date_trunc('week', CURRENT_DATE)),
             COUNT(*) FILTER (WHERE {falta} AND date_trunc('week', a.data_aula) = date_trunc('week', CURRENT_DATE)),
             COUNT(*) FILTER (WHERE a.presente = true AND date_trunc('month', a.data_aula) = date_trunc('month', CURRENT_DATE)),
             COUNT(*) FILTER (WHERE {falta} AND date_trunc('month', a.data_aula) = date_trunc('month', CURRENT_DATE))
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE mp.aluno_id = $1"#,
        falta = FALTA
    );
    let (pres_sem, falt_sem, pres_mes, falt_mes): (i64, i64, i64, i64) = sqlx::query_as(&resumo_sql)
        .bind(aluno_id)
        .fetch_optional(pool)
        .await?
        .unwrap_or((0, 0, 0, 0));

    Ok(Json(serde_json::json!({
        "asaas_ativo": asaas_ativo,
        "contrato": contrato_json,
        "grade": grade_json,
        "proximas_aulas": proximas,
        "reposicoes": {
            "usadas_mes": usadas_mes,
            "max": max_repo,
            "antecedencia_horas": antec_horas,
        },
        "resumo": {
            "presencas_semana": pres_sem,
            "faltas_semana": falt_sem,
            "presencas_mes": pres_mes,
            "faltas_mes": falt_mes,
        },
    })))
}

#[derive(Debug, Deserialize)]
pub struct PresencaBody {
    pub matricula_plano_id: i64,
    pub atribuicao_id: Option<i64>,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
    /// "confirmar" (vou) | "ausencia" (não vou).
    pub acao: String,
}

pub async fn presenca(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Json(body): Json<PresencaBody>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let pool = &state.pool.inner;

    // Resolve instrutora da atribuição (obrigatória p/ criar a aula).
    let instrutora_id: i64 = match body.atribuicao_id {
        Some(aid) => sqlx::query_scalar(
            "SELECT instrutora_id FROM atribuicao_instrutora WHERE id = $1",
        )
        .bind(aid)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| crate::errors::ApiError::BadRequest("atribuição inválida".into()))?,
        None => {
            return Err(crate::errors::ApiError::BadRequest(
                "atribuicao_id é obrigatório".into(),
            ))
        }
    };

    // Regras do estúdio (via plano do contrato).
    let (max_repo, antec_horas, estudio_id): (i32, i32, i64) = sqlx::query_as(
        r#"SELECT e.max_reposicoes_mes, e.antecedencia_reposicao_horas, e.id
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           JOIN estudio e ON e.id = p.estudio_id
           WHERE mp.id = $1"#,
    )
    .bind(body.matricula_plano_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| crate::errors::ApiError::NotFound("matrícula não encontrada".into()))?;

    // Precedência: se a INSTRUTORA já bateu o ponto (finalizada/nao_compareceu),
    // a marcação do aluno NÃO sobrescreve — o registro dela é o que vale.
    let ja_registrada: Option<String> = sqlx::query_scalar(
        "SELECT status FROM aula_ministrada \
         WHERE matricula_plano_id = $1 AND data_aula = $2 AND horario_inicio = $3",
    )
    .bind(body.matricula_plano_id)
    .bind(body.data_aula)
    .bind(body.horario_inicio)
    .fetch_optional(pool)
    .await?;
    if let Some(s) = ja_registrada {
        if s == "finalizada" || s == "nao_compareceu" {
            return Ok(Json(serde_json::json!({
                "ok": false,
                "bloqueado": true,
                "status": s,
                "mensagem": "A instrutora já registrou esta aula; sua marcação não altera o registro dela.",
            })));
        }
    }

    let (status, presente, mut permite_reposicao) = match body.acao.as_str() {
        "confirmar" => ("confirmado", true, false),
        "ausencia" => ("ausencia_justificada", false, false),
        outro => {
            return Err(crate::errors::ApiError::BadRequest(format!(
                "ação inválida: {} (use 'confirmar' ou 'ausencia')",
                outro
            )))
        }
    };

    // Para ausência, decide direito à reposição: antecedência + teto mensal.
    // A DONA tem poder total: concede reposição mesmo fora do prazo (o aluno
    // avisou ela por fora — ex.: idoso ligou). O aluno respeita as regras.
    let mut motivo_reposicao = String::new();
    if body.acao == "ausencia" {
        if user.is_owner() {
            // Dona ignora a antecedência, mas só concede no MÊS VIGENTE.
            let hoje = agora_brasil().date();
            let mesmo_mes = body.data_aula.year() == hoje.year()
                && body.data_aula.month() == hoje.month();
            if mesmo_mes {
                permite_reposicao = true;
                motivo_reposicao = "Reposição concedida pela dona do estúdio.".into();
            } else {
                motivo_reposicao =
                    "A dona só pode conceder reposição no mês vigente.".into();
            }
        } else {
            let aula_dt = body.data_aula.and_time(body.horario_inicio);
            let horas_ate = (aula_dt - agora_brasil()).num_hours();
            let usadas_mes: i64 = sqlx::query_scalar(
                r#"SELECT COUNT(*) FROM aula_ministrada a
                   JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
                   WHERE mp.aluno_id = $1 AND a.permite_reposicao = true
                     AND date_trunc('month', a.data_aula) = date_trunc('month', $2::date)"#,
            )
            .bind(aluno_id)
            .bind(body.data_aula)
            .fetch_one(pool)
            .await
            .unwrap_or(0);

            if horas_ate < antec_horas as i64 {
                motivo_reposicao = format!(
                    "Aviso com menos de {}h de antecedência — sem direito a reposição.",
                    antec_horas
                );
            } else if usadas_mes >= max_repo as i64 {
                motivo_reposicao =
                    format!("Limite de {} reposições no mês já atingido.", max_repo);
            } else {
                permite_reposicao = true;
                motivo_reposicao = "Reposição liberada dentro das regras do estúdio.".into();
            }
        }
    }

    // Upsert da aula (chave: matrícula + data + horário início).
    sqlx::query(
        r#"INSERT INTO aula_ministrada
             (matricula_plano_id, instrutora_id, atribuicao_id, data_aula,
              horario_inicio, horario_fim, status, presente, aula_dada, permite_reposicao)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,$9)
           ON CONFLICT (matricula_plano_id, data_aula, horario_inicio)
           DO UPDATE SET instrutora_id = EXCLUDED.instrutora_id,
                         atribuicao_id = EXCLUDED.atribuicao_id,
                         status = EXCLUDED.status,
                         presente = EXCLUDED.presente,
                         permite_reposicao = EXCLUDED.permite_reposicao,
                         atualizado_em = now()"#,
    )
    .bind(body.matricula_plano_id)
    .bind(instrutora_id)
    .bind(body.atribuicao_id)
    .bind(body.data_aula)
    .bind(body.horario_inicio)
    .bind(body.horario_fim)
    .bind(status)
    .bind(presente)
    .bind(permite_reposicao)
    .execute(pool)
    .await?;

    // Push para dona + instrutora quando o aluno confirma presença ou avisa ausência.
    if body.acao == "ausencia" || body.acao == "confirmar" {
        let queue = state.push_queue.clone();
        let pool2 = pool.clone();
        let cache2 = state.cache.clone();
        let data = body.data_aula;
        let hora = body.horario_inicio;
        let estudio_id2 = estudio_id;
        let instrutora_id2 = instrutora_id;
        let matricula_plano_id2 = body.matricula_plano_id;
        let acao = body.acao.clone();
        tokio::spawn(async move {
            let dados: Option<(i64, String, String)> = sqlx::query_as(
                r#"SELECT e.owner_id,
                          TRIM(u.first_name || ' ' || u.last_name),
                          TRIM(i.first_name || ' ' || i.last_name)
                   FROM estudio e, usuario u, usuario i
                   WHERE e.id = $1 AND u.id = $2 AND i.id = $3"#,
            )
            .bind(estudio_id2)
            .bind(aluno_id)
            .bind(instrutora_id2)
            .fetch_optional(&pool2)
            .await
            .ok()
            .flatten();
            let Some((owner_id, aluno_nome, instrutora_nome)) = dados else { return; };

            if acao == "ausencia" {
                let cfg = services::notif_config_cache::get(&cache2, &pool2, estudio_id2)
                    .await
                    .unwrap_or(services::notif_config_cache::NotifCfg::all_on());
                if !cfg.aluno_marcou_ausencia { return; }
            }

            let mut alvos = vec![owner_id];
            if instrutora_id2 != owner_id {
                alvos.push(instrutora_id2);
            }

            let (title, body_text) = if acao == "confirmar" {
                (
                    "Presença confirmada ✅",
                    format!(
                        "{} confirmou presença na aula de {} às {} (instrutora {}).",
                        aluno_nome,
                        data.format("%d/%m"),
                        hora.format("%H:%M"),
                        instrutora_nome
                    ),
                )
            } else {
                (
                    "Ausência avisada 🔔",
                    format!(
                        "{} avisou que não vai à aula de {} às {} (instrutora {}).",
                        aluno_nome,
                        data.format("%d/%m"),
                        hora.format("%H:%M"),
                        instrutora_nome
                    ),
                )
            };

            for uid in alvos {
                let _ = queue
                    .enqueue(services::push_queue::PushJob {
                        user_id: uid,
                        title: title.to_string(),
                        body: body_text.clone(),
                        data: serde_json::json!({
                            "tipo": if acao == "confirmar" { "confirmacao_presenca" } else { "ausencia" },
                            "aluno_id": aluno_id,
                            "matricula_plano_id": matricula_plano_id2,
                            "data_aula": data.to_string(),
                            "horario_inicio": hora.to_string(),
                            "instrutora_id": instrutora_id2,
                        }),
                        attempts: 0,
                    })
                    .await;
            }
        });
    }

    Ok(Json(serde_json::json!({
        "ok": true,
        "acao": body.acao,
        "status": status,
        "presente": presente,
        "permite_reposicao": permite_reposicao,
        "mensagem": motivo_reposicao,
    })))
}

// ============================================================
// REPOSIÇÕES — créditos, horários livres e agendamento (#11)
// ============================================================

/// Estúdio do aluno (via matrícula ativa → plano).
async fn estudio_do_aluno(state: &AppState, aluno_id: i64) -> Option<i64> {
    sqlx::query_scalar(
        r#"SELECT p.estudio_id FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE mp.aluno_id = $1 AND mp.status = 'ativo'
           ORDER BY mp.data_fim DESC LIMIT 1"#,
    )
    .bind(aluno_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten()
}

/// Créditos de reposição: ausências justificadas com direito, ainda NÃO usadas.
pub async fn reposicao_creditos(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let rows: Vec<(i64, NaiveDate, NaiveTime, NaiveTime, i64, String, Option<String>)> = sqlx::query_as(
        r#"SELECT a.id, a.data_aula, a.horario_inicio, a.horario_fim, a.matricula_plano_id,
                  TRIM(u.first_name || ' ' || u.last_name) AS instrutora_nome,
                  u.foto_perfil AS instrutora_foto
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN usuario u ON u.id = a.instrutora_id
           WHERE mp.aluno_id = $1
             AND a.status = 'ausencia_justificada'
             AND a.permite_reposicao = true
             AND NOT EXISTS (SELECT 1 FROM aula_ministrada r WHERE r.reposicao_de_id = a.id)
           ORDER BY a.data_aula"#,
    )
    .bind(aluno_id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, data, ini, fim, mpid, inome, ifoto)| {
            serde_json::json!({
                "credito_id": id,
                "origem_data": data.to_string(),
                "origem_inicio": ini.to_string(),
                "origem_fim": fim.to_string(),
                "matricula_plano_id": mpid,
                "instrutora_nome": inome,
                "instrutora_foto": ifoto,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

/// GET /api/alunos/{id}/reposicoes/faltas — faltas do MÊS VIGENTE que ainda não
/// viraram crédito. A dona usa pra conceder reposição a idosos que não usam o app.
pub async fn reposicao_faltas(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let rows: Vec<(i64, NaiveDate, NaiveTime, NaiveTime, String, i64, String)> = sqlx::query_as(
        r#"SELECT a.id, a.data_aula, a.horario_inicio, a.horario_fim, a.status,
                  a.matricula_plano_id,
                  TRIM(u.first_name || ' ' || u.last_name) AS instrutora_nome
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN usuario u ON u.id = a.instrutora_id
           WHERE mp.aluno_id = $1
             AND a.status IN ('nao_compareceu','ausencia_justificada','ausencia_profissional')
             AND a.permite_reposicao = false
             AND date_trunc('month', a.data_aula) = date_trunc('month', CURRENT_DATE)
             AND NOT EXISTS (SELECT 1 FROM aula_ministrada r WHERE r.reposicao_de_id = a.id)
           ORDER BY a.data_aula"#,
    )
    .bind(aluno_id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();
    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, data, ini, fim, status, mpid, inome)| {
            serde_json::json!({
                "aula_id": id,
                "data": data.to_string(),
                "horario_inicio": ini.to_string(),
                "horario_fim": fim.to_string(),
                "status": status,
                "matricula_plano_id": mpid,
                "instrutora_nome": inome,
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

#[derive(Debug, Deserialize)]
pub struct CreditoFaltaBody {
    pub aula_id: i64,
}

/// POST /api/alunos/{id}/reposicoes/credito — a DONA transforma uma falta do mês
/// vigente em crédito de reposição (vira `ausencia_justificada` + permite_reposicao).
pub async fn dar_credito_falta(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Json(body): Json<CreditoFaltaBody>,
) -> ApiResult<Json<serde_json::Value>> {
    if !user.is_owner() {
        return Err(crate::errors::ApiError::Forbidden(
            "Só a dona pode conceder crédito de reposição a partir de uma falta".into(),
        ));
    }
    let res = sqlx::query(
        r#"UPDATE aula_ministrada a
             SET status = 'ausencia_justificada', presente = false, aula_dada = false,
                 permite_reposicao = true, valor_instrutora = 0, atualizado_em = NOW()
           FROM matricula_plano mp
           WHERE a.id = $1 AND mp.id = a.matricula_plano_id AND mp.aluno_id = $2
             AND a.status IN ('nao_compareceu','ausencia_justificada','ausencia_profissional')
             AND date_trunc('month', a.data_aula) = date_trunc('month', CURRENT_DATE)
             AND NOT EXISTS (SELECT 1 FROM aula_ministrada r WHERE r.reposicao_de_id = a.id)"#,
    )
    .bind(body.aula_id)
    .bind(aluno_id)
    .execute(&state.pool.inner)
    .await?;
    if res.rows_affected() == 0 {
        return Err(crate::errors::ApiError::BadRequest(
            "Falta inválida (não é do aluno, não é do mês vigente, ou já tem reposição)".into(),
        ));
    }
    Ok(Json(serde_json::json!({"ok": true, "credito_id": body.aula_id})))
}

/// POST /api/alunos/{id}/reposicoes/{aula_id}/cancelar
/// Aluno/dona cancela uma reposição ainda não realizada. O crédito original
/// volta a ficar disponível porque a linha de reposição é removida.
pub async fn cancelar_reposicao(
    State(state): State<AppState>,
    user: AuthUser,
    Path((aluno_id, aula_id)): Path<(i64, i64)>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let row: Option<(chrono::NaiveDate, chrono::NaiveTime, Option<i64>, String)> = sqlx::query_as(
        r#"SELECT a.data_aula, a.horario_inicio, a.reposicao_de_id, a.status
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE a.id = $1 AND mp.aluno_id = $2"#,
    )
    .bind(aula_id)
    .bind(aluno_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let Some((data, hora, reposicao_de, status)) = row else {
        return Err(crate::errors::ApiError::NotFound("Reposição não encontrada".into()));
    };
    if reposicao_de.is_none() {
        return Err(crate::errors::ApiError::BadRequest(
            "Esta aula não é uma reposição.".into(),
        ));
    }
    if !matches!(status.as_str(), "aguardando" | "confirmado") {
        return Err(crate::errors::ApiError::Conflict(
            "Esta reposição já foi realizada e não pode ser cancelada.".into(),
        ));
    }
    if !user.is_owner() && data.and_time(hora) <= agora_brasil() {
        return Err(crate::errors::ApiError::BadRequest(
            "Só é possível cancelar antes do horário da reposição.".into(),
        ));
    }
    sqlx::query("DELETE FROM aula_ministrada WHERE id = $1").bind(aula_id).execute(&state.pool.inner).await?;
    Ok(Json(serde_json::json!({"ok": true, "cancelada": true, "credito_liberado": reposicao_de})))
}

/// Horários livres do estúdio (por data concreta) para agendar uma reposição.
pub async fn reposicao_horarios(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Query(q): Query<PainelQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let horizonte = q.dias.unwrap_or(14).clamp(1, 30);
    let pool = &state.pool.inner;
    let estudio_id = match estudio_do_aluno(&state, aluno_id).await {
        Some(e) => e,
        None => return Ok(Json(serde_json::json!([]))),
    };

    // Atribuições (instrutora + horário + dia) do estúdio + ocupação recorrente (baseline).
    let atribs: Vec<(i64, i64, String, Option<String>, i16, NaiveTime, NaiveTime, i32, i64)> =
        sqlx::query_as(
            r#"SELECT ai.id, ai.instrutora_id,
                      TRIM(u.first_name || ' ' || u.last_name) AS instrutora_nome,
                      u.foto_perfil, d.dia_semana, h.inicio, h.fim, h.capacidade_por_instrutora,
                      (SELECT COUNT(*) FROM matricula m
                         JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
                         WHERE m.atribuicao_id = ai.id AND mp.status = 'ativo')::bigint AS baseline
               FROM atribuicao_instrutora ai
               JOIN horario_disponivel h ON h.id = ai.horario_id
               JOIN dia_disponivel d ON d.id = h.dia_id
               JOIN usuario u ON u.id = ai.instrutora_id
               WHERE d.estudio_id = $1 AND d.ativo = true
               ORDER BY d.dia_semana, h.inicio"#,
        )
        .bind(estudio_id)
        .fetch_all(pool)
        .await
        .unwrap_or_default();

    // Aulas do estúdio no horizonte (para ajustar vagas por data): ausências liberam, reposições ocupam.
    let ajustes: Vec<(Option<i64>, NaiveDate, String, bool)> = sqlx::query_as(
        r#"SELECT a.atribuicao_id, a.data_aula, a.status, (a.reposicao_de_id IS NOT NULL)
           FROM aula_ministrada a
           JOIN atribuicao_instrutora ai ON ai.id = a.atribuicao_id
           JOIN horario_disponivel h ON h.id = ai.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           WHERE d.estudio_id = $1
             AND a.data_aula BETWEEN CURRENT_DATE AND CURRENT_DATE + $2"#,
    )
    .bind(estudio_id)
    .bind(horizonte as i32)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    // Mapa (atribuicao_id, data) -> (ausencias, reposicoes)
    let mut ajuste_map: HashMap<(i64, NaiveDate), (i64, i64)> = HashMap::new();
    for (aid_opt, data, status, is_repo) in &ajustes {
        if let Some(aid) = aid_opt {
            let e = ajuste_map.entry((*aid, *data)).or_insert((0, 0));
            if *is_repo {
                e.1 += 1;
            }
            if matches!(
                status.as_str(),
                "ausencia_justificada" | "nao_compareceu" | "ausencia_profissional"
            ) {
                e.0 += 1;
            }
        }
    }

    // Aulas do próprio aluno no horizonte (para evitar conflito de horário).
    let proprias: Vec<(NaiveDate, NaiveTime)> = sqlx::query_as(
        r#"SELECT a.data_aula, a.horario_inicio FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE mp.aluno_id = $1 AND a.data_aula BETWEEN CURRENT_DATE AND CURRENT_DATE + $2"#,
    )
    .bind(aluno_id)
    .bind(horizonte as i32)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    let ocupadas_aluno: std::collections::HashSet<(NaiveDate, NaiveTime)> =
        proprias.into_iter().collect();

    let agora = agora_brasil();
    let hoje = agora.date();
    let mut slots: Vec<serde_json::Value> = Vec::new();
    for (aid, iid, inome, foto, ds, ini, fim, cap, baseline) in &atribs {
        let alvo = *ds as i64;
        for semana in 0..=(horizonte / 7 + 1) {
            let hoje_dow = hoje.weekday().num_days_from_monday() as i64;
            let delta = ((alvo - hoje_dow).rem_euclid(7)) + semana * 7;
            if delta > horizonte {
                break;
            }
            let data = hoje + Duration::days(delta);
            // só futuro
            if data.and_time(*ini) <= agora {
                continue;
            }
            // conflito com aula do próprio aluno
            if ocupadas_aluno.contains(&(data, *ini)) {
                continue;
            }
            let (aus, rep) = ajuste_map.get(&(*aid, data)).copied().unwrap_or((0, 0));
            let livre = *cap as i64 - baseline + aus - rep;
            if livre <= 0 {
                continue;
            }
            slots.push(serde_json::json!({
                "atribuicao_id": aid,
                "instrutora_id": iid,
                "instrutora_nome": inome,
                "instrutora_foto": foto,
                "data": data.to_string(),
                "dia_nome": crate::handlers::dias::dia_nome(*ds),
                "inicio": ini.to_string(),
                "fim": fim.to_string(),
                "vagas_livres": livre,
            }));
        }
    }
    slots.sort_by(|a, b| {
        let ka = (a["data"].as_str().unwrap_or(""), a["inicio"].as_str().unwrap_or(""));
        let kb = (b["data"].as_str().unwrap_or(""), b["inicio"].as_str().unwrap_or(""));
        ka.cmp(&kb)
    });
    Ok(Json(serde_json::json!(slots)))
}

#[derive(Debug, Deserialize)]
pub struct AgendarReposicaoBody {
    pub credito_id: i64,
    pub atribuicao_id: i64,
    pub data_aula: NaiveDate,
    pub horario_inicio: NaiveTime,
    pub horario_fim: NaiveTime,
}

pub async fn reposicao_agendar(
    State(state): State<AppState>,
    user: AuthUser,
    Path(aluno_id): Path<i64>,
    Json(body): Json<AgendarReposicaoBody>,
) -> ApiResult<Json<serde_json::Value>> {
    autorizar(&user, aluno_id)?;
    let pool = &state.pool.inner;

    // Valida o crédito: pertence ao aluno, tem direito e ainda não foi usado.
    let credito: Option<(i64,)> = sqlx::query_as(
        r#"SELECT a.matricula_plano_id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           WHERE a.id = $1 AND mp.aluno_id = $2
             AND a.status = 'ausencia_justificada' AND a.permite_reposicao = true
             AND NOT EXISTS (SELECT 1 FROM aula_ministrada r WHERE r.reposicao_de_id = a.id)"#,
    )
    .bind(body.credito_id)
    .bind(aluno_id)
    .fetch_optional(pool)
    .await?;
    let matricula_plano_id = credito
        .ok_or_else(|| {
            crate::errors::ApiError::BadRequest(
                "Crédito de reposição inválido ou já utilizado".into(),
            )
        })?
        .0;

    // Limite de reposições por mês (regra do estúdio). Conta as reposições que o
    // aluno já tem no mês da data escolhida (aulas com reposicao_de_id).
    let (max_rep, ja_agendadas): (i32, i64) = sqlx::query_as(
        r#"SELECT e.max_reposicoes_mes,
                  (SELECT COUNT(*) FROM aula_ministrada a
                     JOIN matricula_plano mp2 ON mp2.id = a.matricula_plano_id
                     WHERE mp2.aluno_id = $1
                       AND a.reposicao_de_id IS NOT NULL
                       AND date_trunc('month', a.data_aula) = date_trunc('month', $2::date))
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           JOIN estudio e ON e.id = p.estudio_id
           WHERE mp.id = $3"#,
    )
    .bind(aluno_id)
    .bind(body.data_aula)
    .bind(matricula_plano_id)
    .fetch_one(pool)
    .await?;
    if ja_agendadas >= max_rep as i64 {
        return Err(crate::errors::ApiError::Conflict(format!(
            "Limite de {} reposições no mês já foi atingido.",
            max_rep
        )));
    }

    // Instrutora do slot.
    let instrutora_id: i64 =
        sqlx::query_scalar("SELECT instrutora_id FROM atribuicao_instrutora WHERE id = $1")
            .bind(body.atribuicao_id)
            .fetch_optional(pool)
            .await?
            .ok_or_else(|| crate::errors::ApiError::BadRequest("Atribuição inválida".into()))?;

    // Deve ser no futuro.
    if body.data_aula.and_time(body.horario_inicio) <= agora_brasil() {
        return Err(crate::errors::ApiError::BadRequest(
            "Escolha um horário no futuro".into(),
        ));
    }

    // Confere vaga livre nesse slot/data.
    let livre: i64 = sqlx::query_scalar(
        r#"SELECT h.capacidade_por_instrutora
             - (SELECT COUNT(*) FROM matricula m
                  JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
                  WHERE m.atribuicao_id = $1 AND mp.status = 'ativo')
             + (SELECT COUNT(*) FROM aula_ministrada a
                  WHERE a.atribuicao_id = $1 AND a.data_aula = $2
                    AND a.status IN ('ausencia_justificada','nao_compareceu','ausencia_profissional'))
             - (SELECT COUNT(*) FROM aula_ministrada a
                  WHERE a.atribuicao_id = $1 AND a.data_aula = $2 AND a.reposicao_de_id IS NOT NULL)
           FROM atribuicao_instrutora ai
           JOIN horario_disponivel h ON h.id = ai.horario_id
           WHERE ai.id = $1"#,
    )
    .bind(body.atribuicao_id)
    .bind(body.data_aula)
    .fetch_optional(pool)
    .await?
    .unwrap_or(0);
    if livre <= 0 {
        return Err(crate::errors::ApiError::Conflict(
            "Esse horário lotou. Escolha outro.".into(),
        ));
    }

    // Cria a reposição (aguardando). Conflito de chave = aluno já tem aula nesse horário.
    let inserted = sqlx::query(
        r#"INSERT INTO aula_ministrada
             (matricula_plano_id, instrutora_id, atribuicao_id, data_aula,
              horario_inicio, horario_fim, status, presente, aula_dada, permite_reposicao,
              reposicao_de_id)
           VALUES ($1,$2,$3,$4,$5,$6,'aguardando',false,false,false,$7)
           ON CONFLICT (matricula_plano_id, data_aula, horario_inicio) DO NOTHING"#,
    )
    .bind(matricula_plano_id)
    .bind(instrutora_id)
    .bind(body.atribuicao_id)
    .bind(body.data_aula)
    .bind(body.horario_inicio)
    .bind(body.horario_fim)
    .bind(body.credito_id)
    .execute(pool)
    .await?
    .rows_affected();

    if inserted == 0 {
        return Err(crate::errors::ApiError::Conflict(
            "Você já tem uma aula nesse horário.".into(),
        ));
    }

    // Push pra dona: reposição agendada. Gated por notif_reposicao_agendada.
    {
        let queue = state.push_queue.clone();
        let pool2 = pool.clone();
        let cache2 = state.cache.clone();
        let data = body.data_aula;
        let hora = body.horario_inicio;
        tokio::spawn(async move {
            let dados: Option<(i64, i64, String)> = sqlx::query_as(
                r#"SELECT e.id, e.owner_id, TRIM(u.first_name || ' ' || u.last_name)
                   FROM matricula_plano mp
                   JOIN plano p ON p.id = mp.plano_id
                   JOIN estudio e ON e.id = p.estudio_id
                   JOIN usuario u ON u.id = $2
                   WHERE mp.id = $1"#,
            )
            .bind(matricula_plano_id)
            .bind(aluno_id)
            .fetch_optional(&pool2)
            .await
            .ok()
            .flatten();
            if let Some((estudio_id, owner_id, aluno_nome)) = dados {
                // Gate: respeita flag do estúdio.
                let cfg = services::notif_config_cache::get(&cache2, &pool2, estudio_id)
                    .await
                    .unwrap_or(services::notif_config_cache::NotifCfg::all_on());
                if !cfg.reposicao_agendada { return; }
                let _ = queue
                    .enqueue(services::push_queue::PushJob {
                        user_id: owner_id,
                        title: "Reposição agendada 🔁".into(),
                        body: format!(
                            "{} agendou reposição para {} às {}",
                            aluno_nome,
                            data.format("%d/%m"),
                            hora.format("%H:%M")
                        ),
                        data: serde_json::json!({"tipo": "reposicao", "aluno_id": aluno_id}),
                        attempts: 0,
                    })
                    .await;
            }
        });
    }

    Ok(Json(serde_json::json!({
        "ok": true,
        "mensagem": "Reposição agendada com sucesso!",
        "data": body.data_aula.to_string(),
        "inicio": body.horario_inicio.to_string(),
    })))
}
