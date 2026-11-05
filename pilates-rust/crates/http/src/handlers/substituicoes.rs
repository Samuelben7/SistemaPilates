//! Substituição de aulas entre instrutoras.
//!
//! - `POST /api/substituicoes`               → cria pedido/atribuição.
//! - `GET  /api/substituicoes`               → lista (dona: do estúdio; instrutora: dela + abertas).
//! - `POST /api/substituicoes/{id}/aceitar`  → instrutora aceita (vira substituta).
//! - `POST /api/substituicoes/{id}/recusar`  → instrutora recusa (pedido direto).
//! - `POST /api/substituicoes/{id}/cancelar` → origem/dona cancela.
//!
//! Efeito: quando a substituição está `aceita`, ao registrar/dar uma aula da
//! instrutora de origem naquele dia, o `AulaService::registrar` credita a aula à
//! substituta (o valor segue quem deu a aula) e marca `substituicao_de_instrutora_id`.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{Datelike, NaiveDate};
use serde::Deserialize;

use crate::{errors::ApiError, errors::ApiResult, extractors::AuthUser, state::AppState};
use services::push_queue::PushJob;

#[derive(Debug, Deserialize)]
pub struct CriarBody {
    pub data: NaiveDate,
    pub instrutora_origem_id: Option<i64>,   // dona informa; instrutora = ela mesma
    pub instrutora_substituta_id: Option<i64>, // None = aberta (todas)
    pub horario_inicio: Option<chrono::NaiveTime>, // None = dia todo
    pub horario_fim: Option<chrono::NaiveTime>,
    pub observacao: Option<String>,
}

/// Estúdio do usuário (dona pelo owner_id; instrutora pela relação).
async fn estudio_do_user(state: &AppState, user: &AuthUser) -> ApiResult<i64> {
    let eid: Option<i64> = if user.is_owner() {
        sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
            .bind(user.user_id)
            .fetch_optional(&state.pool.inner)
            .await?
    } else {
        sqlx::query_scalar(
            "SELECT estudio_id FROM estudio_instrutora WHERE instrutora_id = $1 ORDER BY estudio_id LIMIT 1",
        )
        .bind(user.user_id)
        .fetch_optional(&state.pool.inner)
        .await?
    };
    eid.ok_or_else(|| ApiError::BadRequest("Estúdio não encontrado para o usuário".into()))
}

async fn nome_usuario(state: &AppState, id: i64) -> String {
    sqlx::query_scalar::<_, String>(
        "SELECT TRIM(first_name || ' ' || last_name) FROM usuario WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten()
    .unwrap_or_else(|| "Instrutora".into())
}

async fn owner_do_estudio(state: &AppState, estudio_id: i64) -> Option<i64> {
    sqlx::query_scalar::<_, i64>("SELECT owner_id FROM estudio WHERE id = $1")
        .bind(estudio_id)
        .fetch_optional(&state.pool.inner)
        .await
        .ok()
        .flatten()
}

fn data_fmt(d: NaiveDate) -> String {
    d.format("%d/%m").to_string()
}

// ==========================================
// CRIAR
// ==========================================
pub async fn criar(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CriarBody>,
) -> ApiResult<Json<serde_json::Value>> {
    if !(user.is_owner() || user.is_instrutora()) {
        return Err(ApiError::Forbidden(
            "Apenas a dona ou uma instrutora podem pedir substituição".into(),
        ));
    }
    let estudio_id = estudio_do_user(&state, &user).await?;
    let pool = &state.pool.inner;

    let origem_id = if user.is_owner() {
        body.instrutora_origem_id
            .ok_or_else(|| ApiError::BadRequest("instrutora_origem_id é obrigatório".into()))?
    } else {
        user.user_id
    };
    let substituta_id = body.instrutora_substituta_id;
    if substituta_id == Some(origem_id) {
        return Err(ApiError::BadRequest(
            "A substituta não pode ser a própria instrutora de origem".into(),
        ));
    }

    // TODA substituição precisa ser ACEITA pela colega — nunca entra aceita direto.
    // Específica → pendente (vai pra colega aceitar); sem substituta → aberta (todas).
    // `criado_por_dona` habilita a EXCEÇÃO de lotação no aceitar (a dona pode furar
    // turma cheia; instrutora pedindo não pode).
    let status = if substituta_id.is_some() { "pendente" } else { "aberta" };
    let criado_por_dona = user.is_owner();

    let id: i64 = sqlx::query_scalar(
        r#"INSERT INTO substituicao
             (estudio_id, instrutora_origem_id, instrutora_substituta_id, data, status,
              criado_por_id, observacao, horario_inicio, horario_fim, criado_por_dona)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id"#,
    )
    .bind(estudio_id)
    .bind(origem_id)
    .bind(substituta_id)
    .bind(body.data)
    .bind(status)
    .bind(user.user_id)
    .bind(&body.observacao)
    .bind(body.horario_inicio)
    .bind(body.horario_fim)
    .bind(criado_por_dona)
    .fetch_one(pool)
    .await?;

    // Notificações (gated por estúdio: notif_substituicao).
    let notif_on = services::notif_config_cache::get(&state.cache, pool, estudio_id)
        .await
        .map(|c| c.substituicao)
        .unwrap_or(true);
    if notif_on {
        let origem_nome = nome_usuario(&state, origem_id).await;
        let data_str = data_fmt(body.data);
        let quando = match body.horario_inicio {
            Some(h) => format!("{} às {}", data_str, &h.format("%H:%M").to_string()),
            None => format!("{} (dia todo)", data_str),
        };
        let queue = state.push_queue.clone();
        let owner_id = owner_do_estudio(&state, estudio_id).await;
        if status == "aberta" {
            let mut alvos: Vec<i64> = sqlx::query_scalar(
                "SELECT instrutora_id FROM estudio_instrutora WHERE estudio_id = $1 AND instrutora_id <> $2",
            )
            .bind(estudio_id)
            .bind(origem_id)
            .fetch_all(pool)
            .await
            .unwrap_or_default();
            // A dona acompanha o pedido, mas não pode aceitar no lugar da colega.
            if let Some(owner) = owner_id {
                if owner != user.user_id && owner != origem_id && !alvos.contains(&owner) {
                    alvos.push(owner);
                }
            }
            for uid in alvos {
                let mut data = serde_json::json!({
                    "tipo": "substituicao",
                    "substituicao_id": id,
                });
                // Só as instrutoras recebem a ação "Aceitar". A dona apenas acompanha.
                if owner_id != Some(uid) {
                    data["category_id"] = serde_json::json!("substituicao");
                }
                let _ = queue
                    .enqueue(PushJob {
                        user_id: uid,
                        title: "Pedido de substituição 🔄".into(),
                        body: if owner_id == Some(uid) {
                            format!("{} abriu um pedido de substituição em {}.", origem_nome, quando)
                        } else {
                            format!("{} precisa de substituição em {}. Toque para aceitar.", origem_nome, quando)
                        },
                        data,
                        attempts: 0,
                    })
                    .await;
            }
        } else if let Some(sid) = substituta_id {
            let _ = queue
                .enqueue(PushJob {
                    user_id: sid,
                    title: "Pedido de substituição 🔄".into(),
                    body: format!("{} pediu que você cubra as aulas de {}. Toque para aceitar.", origem_nome, quando),
                    data: serde_json::json!({
                        "tipo": "substituicao",
                        "substituicao_id": id,
                        "category_id": "substituicao",
                    }),
                    attempts: 0,
                })
                .await;
            // Dona também acompanha pedidos direcionados (sem poder aceitar por ela).
            if let Some(owner) = owner_id {
                if owner != user.user_id && owner != origem_id && owner != sid {
                    let _ = queue
                        .enqueue(PushJob {
                            user_id: owner,
                            title: "Pedido de substituição 🔄".into(),
                            body: format!("{} pediu substituição em {} para {}.", origem_nome, quando, nome_usuario(&state, sid).await),
                            data: serde_json::json!({"tipo":"substituicao","substituicao_id":id}),
                            attempts: 0,
                        })
                        .await;
                }
            }
        }
    }

    Ok(Json(serde_json::json!({"id": id, "status": status})))
}

// ==========================================
// LISTAR
// ==========================================
type SubRow = (
    i64,                        // id
    NaiveDate,                  // data
    String,                     // status
    i64,                        // origem_id
    Option<i64>,                // substituta_id
    Option<String>,             // observacao
    String,                     // origem_nome
    Option<String>,             // substituta_nome
    Option<chrono::NaiveTime>,  // horario_inicio
    Option<chrono::NaiveTime>,  // horario_fim
);

pub async fn listar(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let estudio_id = estudio_do_user(&state, &user).await?;
    let pool = &state.pool.inner;

    // Expira automáticamente substituições cuja data já passou sem resposta.
    // Se ninguém respondeu até o dia seguinte, fica como 'sem_resposta'.
    let _ = sqlx::query(
        "UPDATE substituicao SET status='expirada', respondido_em=NOW() \
         WHERE data < CURRENT_DATE AND status IN ('aberta','pendente')",
    )
    .execute(pool)
    .await;

    let base = r#"SELECT s.id, s.data, s.status, s.instrutora_origem_id, s.instrutora_substituta_id,
                         s.observacao,
                         TRIM(o.first_name || ' ' || o.last_name) AS origem_nome,
                         TRIM(sub.first_name || ' ' || sub.last_name) AS substituta_nome,
                         s.horario_inicio, s.horario_fim
                  FROM substituicao s
                  JOIN usuario o ON o.id = s.instrutora_origem_id
                  LEFT JOIN usuario sub ON sub.id = s.instrutora_substituta_id
                  WHERE s.estudio_id = $1 "#;

    let rows: Vec<SubRow> = if user.is_owner() {
        sqlx::query_as(&format!("{base} ORDER BY s.data DESC, s.id DESC"))
            .bind(estudio_id)
            .fetch_all(pool)
            .await?
    } else {
        // Instrutora: as dela (origem/substituta) + abertas (que não sejam dela).
        sqlx::query_as(&format!(
            "{base} AND (s.instrutora_origem_id = $2 OR s.instrutora_substituta_id = $2 \
                        OR (s.status = 'aberta' AND s.instrutora_origem_id <> $2)) \
             ORDER BY s.data DESC, s.id DESC"
        ))
        .bind(estudio_id)
        .bind(user.user_id)
        .fetch_all(pool)
        .await?
    };

    let list: Vec<_> = rows
        .into_iter()
        .map(|(id, data, status, oid, sid, obs, onome, snome, hi, hf)| {
            serde_json::json!({
                "id": id,
                "data": data.to_string(),
                "status": status,
                "instrutora_origem_id": oid,
                "instrutora_origem_nome": onome,
                "instrutora_substituta_id": sid,
                "instrutora_substituta_nome": snome,
                "observacao": obs,
                "horario_inicio": hi.map(|t| t.to_string()),
                "horario_fim": hf.map(|t| t.to_string()),
            })
        })
        .collect();
    Ok(Json(serde_json::json!(list)))
}

// ==========================================
// ACEITAR / RECUSAR / CANCELAR
// ==========================================
struct SubInfo {
    estudio_id: i64,
    origem_id: i64,
    substituta_id: Option<i64>,
    status: String,
    data: NaiveDate,
    horario_inicio: Option<chrono::NaiveTime>,
    criado_por_dona: bool,
}

async fn carregar_sub(state: &AppState, id: i64) -> ApiResult<SubInfo> {
    let row: Option<(i64, i64, Option<i64>, String, NaiveDate, Option<chrono::NaiveTime>, bool)> =
        sqlx::query_as(
            "SELECT estudio_id, instrutora_origem_id, instrutora_substituta_id, status, data, \
             horario_inicio, criado_por_dona FROM substituicao WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&state.pool.inner)
        .await?;
    let (estudio_id, origem_id, substituta_id, status, data, horario_inicio, criado_por_dona) =
        row.ok_or_else(|| ApiError::NotFound("Substituição não encontrada".into()))?;
    Ok(SubInfo { estudio_id, origem_id, substituta_id, status, data, horario_inicio, criado_por_dona })
}

/// Retorna true se a instrutora já tem turma CHEIA no slot (dia da semana + horário).
/// Usado pra impedir que uma instrutora aceite cobrir onde já está lotada
/// (só a dona pode criar exceção).
async fn turma_cheia(
    state: &AppState,
    instrutora_id: i64,
    data: NaiveDate,
    horario_inicio: chrono::NaiveTime,
) -> bool {
    let dia_semana = data.weekday().num_days_from_monday() as i16;
    let row: Option<(i32, i64)> = sqlx::query_as(
        r#"SELECT h.capacidade_por_instrutora,
                  (SELECT COUNT(*) FROM matricula m
                     JOIN matricula_plano mp ON mp.id = m.matricula_plano_id AND mp.status = 'ativo'
                     WHERE m.atribuicao_id = ai.id)
           FROM atribuicao_instrutora ai
           JOIN horario_disponivel h ON h.id = ai.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           WHERE ai.instrutora_id = $1 AND d.dia_semana = $2 AND h.inicio = $3
           LIMIT 1"#,
    )
    .bind(instrutora_id)
    .bind(dia_semana)
    .bind(horario_inicio)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    match row {
        Some((cap, ocupadas)) => ocupadas >= cap as i64,
        None => false, // não tem turma nesse slot → sem conflito de lotação
    }
}

pub async fn aceitar(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    if !user.is_instrutora() {
        return Err(ApiError::Forbidden("Só uma instrutora pode aceitar".into()));
    }
    let sub = carregar_sub(&state, id).await?;
    if sub.status != "aberta" && sub.status != "pendente" {
        return Err(ApiError::Conflict(format!(
            "Substituição já está '{}'.",
            sub.status
        )));
    }
    if sub.status == "pendente" && sub.substituta_id != Some(user.user_id) {
        return Err(ApiError::Forbidden("Este pedido é direcionado a outra instrutora".into()));
    }
    if sub.origem_id == user.user_id {
        return Err(ApiError::BadRequest("Você não pode cobrir sua própria aula".into()));
    }
    // Regra de lotação: se a substituta já tem turma CHEIA nesse horário, ela NÃO
    // pode aceitar — a menos que a DONA tenha criado o pedido (exceção autorizada).
    if !sub.criado_por_dona {
        if let Some(hi) = sub.horario_inicio {
            if turma_cheia(&state, user.user_id, sub.data, hi).await {
                return Err(ApiError::Conflict(
                    "Sua turma nesse horário está cheia. Só a dona pode te escalar (exceção).".into(),
                ));
            }
        }
    }
    // Precisa ser do mesmo estúdio.
    let pertence: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM estudio_instrutora WHERE instrutora_id = $1 AND estudio_id = $2)",
    )
    .bind(user.user_id)
    .bind(sub.estudio_id)
    .fetch_one(&state.pool.inner)
    .await?;
    if !pertence {
        return Err(ApiError::Forbidden("Você não pertence a este estúdio".into()));
    }

    sqlx::query(
        "UPDATE substituicao SET instrutora_substituta_id = $1, status = 'aceita', \
         respondido_em = NOW() WHERE id = $2",
    )
    .bind(user.user_id)
    .bind(id)
    .execute(&state.pool.inner)
    .await?;

    // Se a aula já foi lançada antes do aceite, move as linhas existentes para
    // a substituta. Sem isso, aceitar depois não corrigia o financeiro/agenda.
    let moved = sqlx::query(
        r#"UPDATE aula_ministrada a
           SET instrutora_id = $1,
               substituicao_de_instrutora_id = $2,
               atualizado_em = NOW()
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE a.matricula_plano_id = mp.id
             AND p.estudio_id = $3
             AND a.instrutora_id = $2
             AND a.data_aula = $4
             AND ($5::time IS NULL OR a.horario_inicio = $5)"#,
    )
    .bind(user.user_id)
    .bind(sub.origem_id)
    .bind(sub.estudio_id)
    .bind(sub.data)
    .bind(sub.horario_inicio)
    .execute(&state.pool.inner)
    .await?;

    if moved.rows_affected() > 0 {
        // Recalcula os valores com o contrato da substituta.
        let _ = services::aula_service::AulaService::recalcular_valores_estudio(
            &state.pool.inner,
            sub.estudio_id,
        )
        .await;
    }

    // Notifica origem + dona. O texto precisa dizer QUEM será substituída,
    // em que dia e, quando houver, em qual horário.
    let substituta_nome = nome_usuario(&state, user.user_id).await;
    let origem_nome = nome_usuario(&state, sub.origem_id).await;
    let data_str = data_fmt(sub.data);
    let quando = match sub.horario_inicio {
        Some(h) => format!("{} às {}", data_str, h.format("%H:%M")),
        None => format!("{} (dia todo)", data_str),
    };
    let queue = state.push_queue.clone();
    let mut alvos = vec![sub.origem_id];
    if let Some(owner) = owner_do_estudio(&state, sub.estudio_id).await {
        if owner != sub.origem_id {
            alvos.push(owner);
        }
    }
    for uid in alvos {
        let _ = queue
            .enqueue(PushJob {
                user_id: uid,
                title: "Substituição aceita ✅".into(),
                body: format!(
                    "{} aceitou cobrir as aulas de {} em {}.",
                    substituta_nome, origem_nome, quando
                ),
                data: serde_json::json!({"tipo":"substituicao","substituicao_id":id}),
                attempts: 0,
            })
            .await;
    }

    Ok(Json(serde_json::json!({"id": id, "status": "aceita"})))
}

pub async fn recusar(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    if !user.is_instrutora() {
        return Err(ApiError::Forbidden("Só uma instrutora pode recusar".into()));
    }
    let sub = carregar_sub(&state, id).await?;
    if sub.status != "pendente" {
        return Err(ApiError::Conflict("Só dá pra recusar um pedido pendente".into()));
    }
    if sub.substituta_id != Some(user.user_id) {
        return Err(ApiError::Forbidden("Este pedido é de outra instrutora".into()));
    }
    sqlx::query("UPDATE substituicao SET status = 'recusada', respondido_em = NOW() WHERE id = $1")
        .bind(id)
        .execute(&state.pool.inner)
        .await?;

    let nome = nome_usuario(&state, user.user_id).await;
    let _ = state
        .push_queue
        .enqueue(PushJob {
            user_id: sub.origem_id,
            title: "Substituição recusada".into(),
            body: format!("{} não pôde cobrir {}.", nome, data_fmt(sub.data)),
            data: serde_json::json!({"tipo":"substituicao","substituicao_id":id}),
            attempts: 0,
        })
        .await;
    Ok(Json(serde_json::json!({"id": id, "status": "recusada"})))
}

pub async fn cancelar(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    let sub = carregar_sub(&state, id).await?;
    // Origem ou dona podem cancelar.
    let pode = user.is_owner() || sub.origem_id == user.user_id;
    if !pode {
        return Err(ApiError::Forbidden("Sem permissão para cancelar".into()));
    }
    if sub.status == "cancelada" {
        return Ok(Json(serde_json::json!({"id": id, "status": "cancelada"})));
    }

    // Só é reversível antes do horário da aula (dia todo = até o fim do dia).
    let inicio = sub
        .horario_inicio
        .map(|h| sub.data.and_time(h))
        .unwrap_or_else(|| sub.data.and_hms_opt(23, 59, 59).unwrap());
    if inicio <= (chrono::Utc::now() - chrono::Duration::hours(3)).naive_utc() {
        return Err(ApiError::BadRequest(
            "Só é possível cancelar a substituição antes do horário da aula.".into(),
        ));
    }

    // Se já estava aceita, devolve as aulas que foram movidas para a substituta.
    if sub.status == "aceita" {
        if let Some(substituta) = sub.substituta_id {
            let moved = sqlx::query(
                r#"UPDATE aula_ministrada a
                   SET instrutora_id = $2,
                       substituicao_de_instrutora_id = NULL,
                       atualizado_em = NOW()
                   FROM matricula_plano mp
                   JOIN plano p ON p.id = mp.plano_id
                   WHERE a.matricula_plano_id = mp.id
                     AND p.estudio_id = $3
                     AND a.instrutora_id = $1
                     AND a.substituicao_de_instrutora_id = $2
                     AND a.data_aula = $4
                     AND ($5::time IS NULL OR a.horario_inicio = $5)"#,
            )
            .bind(substituta)
            .bind(sub.origem_id)
            .bind(sub.estudio_id)
            .bind(sub.data)
            .bind(sub.horario_inicio)
            .execute(&state.pool.inner)
            .await?;
            if moved.rows_affected() > 0 {
                let _ = services::aula_service::AulaService::recalcular_valores_estudio(
                    &state.pool.inner,
                    sub.estudio_id,
                )
                .await;
            }
        }
    }

    sqlx::query("UPDATE substituicao SET status = 'cancelada', respondido_em = NOW() WHERE id = $1")
        .bind(id)
        .execute(&state.pool.inner)
        .await?;
    Ok(Json(serde_json::json!({"id": id, "status": "cancelada"})))
}
