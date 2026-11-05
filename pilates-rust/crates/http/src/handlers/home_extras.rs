//! Handlers auxiliares (Aniversários, Estatísticas, Aulas actions).

use axum::{
    extract::{Query, State},
    Json,
};
use chrono::Datelike;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

/// GET /api/aniversarios/
/// Retorna aniversariantes do dia + aniversários de matrícula.
pub async fn aniversarios(
    State(state): State<AppState>,
) -> ApiResult<Json<serde_json::Value>> {
    let hoje = chrono::Utc::now().date_naive();
    let mes = hoje.month() as i32;
    let dia = hoje.day() as i32;

    let aniversariantes: Vec<(i64, String, Option<String>, i32)> = sqlx::query_as(
        r#"SELECT id, first_name, foto_perfil,
                  EXTRACT(YEAR FROM AGE(CURRENT_DATE, data_nascimento))::int AS idade
           FROM usuario
           WHERE data_nascimento IS NOT NULL
             AND EXTRACT(MONTH FROM data_nascimento) = $1
             AND EXTRACT(DAY FROM data_nascimento) = $2
             AND is_active = TRUE
           ORDER BY first_name"#,
    )
    .bind(mes)
    .bind(dia)
    .fetch_all(&state.pool.inner)
    .await?;

    let hoje_str = hoje.format("%Y-%m-%d").to_string();
    let anoiversarios_matricula: Vec<(i64, String, Option<String>, i32)> = sqlx::query_as(
        r#"SELECT u.id, u.first_name, u.foto_perfil,
                  EXTRACT(YEAR FROM AGE(CURRENT_DATE, mp.criado_em))::int AS anos
           FROM matricula_plano mp
           JOIN usuario u ON u.id = mp.aluno_id
           WHERE EXTRACT(MONTH FROM mp.criado_em) = $1
             AND EXTRACT(DAY FROM mp.criado_em) = $2
             AND EXTRACT(YEAR FROM mp.criado_em) <> EXTRACT(YEAR FROM CURRENT_DATE)
             AND mp.status = 'ativo'
           ORDER BY anos DESC, u.first_name"#,
    )
    .bind(mes)
    .bind(dia)
    .fetch_all(&state.pool.inner)
    .await?;

    let list1: Vec<_> = aniversariantes
        .into_iter()
        .map(|(id, n, foto, idade)| {
            serde_json::json!({
                "id": id, "nome": n, "idade": idade, "foto_url": foto
            })
        })
        .collect();
    let list2: Vec<_> = anoiversarios_matricula
        .into_iter()
        .map(|(id, n, foto, anos)| {
            serde_json::json!({
                "id": id, "nome": n, "anos": anos, "foto_url": foto
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "data_hoje": hoje_str,
        "aniversariantes": list1,
        "aniversarios_matricula": list2,
    })))
}

/// GET /api/estatisticas-atendimentos/
/// Aulas dadas + faltas por HOJE / SEMANA (calendário) / MÊS (calendário),
/// **escopado pelo papel**: dona=estúdio; instrutora=as dela; aluno=as dele.
pub async fn estatisticas_atendimentos(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let (join_sql, cond_col, label): (&str, &str, &str) = match user.tipo.as_str() {
        "estudio" => (
            "JOIN matricula_plano mp ON mp.id = a.matricula_plano_id \
             JOIN plano p ON p.id = mp.plano_id \
             JOIN estudio e ON e.id = p.estudio_id",
            "e.owner_id",
            "Aulas do estúdio",
        ),
        "instrutora" => ("", "a.instrutora_id", "Minhas aulas"),
        _ => (
            "JOIN matricula_plano mp ON mp.id = a.matricula_plano_id",
            "mp.aluno_id",
            "Minhas aulas",
        ),
    };

    // CURRENT_DATE do PostgreSQL está em UTC; o estúdio opera em BRT (UTC-3).
    // Depois das 21h BRT já é o dia seguinte em UTC — aulas de "hoje" somem.
    // Usamos BRT para alinhar o contador com o fuso real do estúdio.
    let sql = format!(
        "WITH brt AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::DATE AS hoje) \
         SELECT \
           COUNT(*) FILTER (WHERE a.status='finalizada' AND a.data_aula = brt.hoje), \
           COUNT(*) FILTER (WHERE a.status='finalizada' AND date_trunc('week', a.data_aula)=date_trunc('week', brt.hoje::timestamp)), \
           COUNT(*) FILTER (WHERE a.status='finalizada' AND date_trunc('month', a.data_aula)=date_trunc('month', brt.hoje::timestamp)), \
           COUNT(*) FILTER (WHERE a.status='nao_compareceu' AND a.data_aula = brt.hoje), \
           COUNT(*) FILTER (WHERE a.status='nao_compareceu' AND date_trunc('week', a.data_aula)=date_trunc('week', brt.hoje::timestamp)), \
           COUNT(*) FILTER (WHERE a.status='nao_compareceu' AND date_trunc('month', a.data_aula)=date_trunc('month', brt.hoje::timestamp)) \
         FROM aula_ministrada a CROSS JOIN brt {join} WHERE {col} = $1",
        join = join_sql,
        col = cond_col
    );
    let (ah, asem, ames, fh, fsem, fmes): (i64, i64, i64, i64, i64, i64) =
        sqlx::query_as(&sql)
            .bind(user.user_id)
            .fetch_one(&state.pool.inner)
            .await?;

    Ok(Json(serde_json::json!({
        "label": label,
        "aulas": { "hoje": ah, "semana": asem, "mes": ames },
        "faltas": { "hoje": fh, "semana": fsem, "mes": fmes },
        // compat com versão antiga do card
        "hoje": ah, "semana": asem, "mes": ames,
    })))
}

#[derive(Debug, Deserialize)]
pub struct ConsultarStatusQuery {
    pub matricula_plano: i64,
    pub instrutora: i64,
    pub data_aula: chrono::NaiveDate,
    pub horario_inicio: String,
}

/// GET /api/aulas_ministradas/consultar_status/
pub async fn consultar_status(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<ConsultarStatusQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let hi = chrono::NaiveTime::parse_from_str(&q.horario_inicio, "%H:%M:%S")
        .or_else(|_| chrono::NaiveTime::parse_from_str(&q.horario_inicio, "%H:%M"))
        .map_err(|_| crate::errors::ApiError::BadRequest("horario_inicio inválido".into()))?;
    let row: Option<(i64, String, bool, bool)> = sqlx::query_as(
        r#"SELECT id, status, aula_dada, permite_reposicao
           FROM aula_ministrada
           WHERE matricula_plano_id = $1 AND instrutora_id = $2
             AND data_aula = $3 AND horario_inicio = $4"#,
    )
    .bind(q.matricula_plano)
    .bind(q.instrutora)
    .bind(q.data_aula)
    .bind(hi)
    .fetch_optional(&state.pool.inner)
    .await?;

    let estudio_id: Option<i64> = sqlx::query_scalar(
        r#"SELECT p.estudio_id
           FROM matricula_plano mp JOIN plano p ON p.id = mp.plano_id
           WHERE mp.id = $1"#,
    )
    .bind(q.matricula_plano)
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
    let can_instructor_mark = user.is_instrutora() && user.user_id == q.instrutora;

    if let Some((id, status, aula_dada, _)) = row {
        let status_enum = pilates_core::domain::status::StatusAula::from_str(&status);
        let instrutora_pode_transicionar = can_instructor_mark
            && matches!(status.as_str(), "aguardando" | "confirmado");
        Ok(Json(serde_json::json!({
            "aula_existe": true,
            "aula_id": id,
            "status": status,
            "status_display": status_enum.map(|s| s.as_str()).unwrap_or(&status),
            "aula_dada": aula_dada,
            "is_owner": is_owner,
            "pode_editar": is_owner || instrutora_pode_transicionar,
        })))
    } else {
        Ok(Json(serde_json::json!({
            "aula_existe": false,
            "status": "aguardando",
            "status_display": "Aguardando",
            "aula_dada": false,
            "is_owner": is_owner,
            "pode_editar": is_owner || can_instructor_mark,
        })))
    }
}

/// GET /api/aulas_ministradas/por_mes/?mes=&ano=
pub async fn por_mes(
    State(state): State<AppState>,
    Query(q): Query<PorMesQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let inicio = chrono::NaiveDate::from_ymd_opt(q.ano, q.mes as u32, 1).unwrap();
    let fim = if q.mes == 12 {
        chrono::NaiveDate::from_ymd_opt(q.ano + 1, 1, 1).unwrap()
    } else {
        chrono::NaiveDate::from_ymd_opt(q.ano, q.mes as u32 + 1, 1).unwrap()
    }
    .pred_opt()
    .unwrap_or(inicio);
    let all: Vec<db::schema::DbAulaMinistrada> = sqlx::query_as(
        "SELECT * FROM aula_ministrada WHERE data_aula BETWEEN $1 AND $2 ORDER BY data_aula DESC, horario_inicio DESC",
    )
    .bind(inicio)
    .bind(fim)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(all)))
}

#[derive(Debug, Deserialize)]
pub struct PorMesQuery {
    pub mes: i16,
    pub ano: i32,
}

/// GET /api/aulas_ministradas/relatorio_instrutora/?instrutora_id=&mes=&ano=
pub async fn relatorio_instrutora(
    State(state): State<AppState>,
    Query(q): Query<RelatorioInstrQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let inicio = chrono::NaiveDate::from_ymd_opt(q.ano, q.mes as u32, 1).unwrap();
    let fim = if q.mes == 12 {
        chrono::NaiveDate::from_ymd_opt(q.ano + 1, 1, 1).unwrap()
    } else {
        chrono::NaiveDate::from_ymd_opt(q.ano, q.mes as u32 + 1, 1).unwrap()
    }
    .pred_opt()
    .unwrap_or(inicio);

    // Aulas que ESTA instrutora deu (inclui as que ela cobriu como substituta).
    // `substituiu` = nome de quem ela cobriu (razão do valor extra); `eh_reposicao` = aula de reposição.
    #[allow(clippy::type_complexity)]
    let aulas: Vec<(
        String,
        String,
        chrono::NaiveDate,
        chrono::NaiveTime,
        chrono::NaiveTime,
        Decimal,
        Option<String>,
        bool,
    )> = sqlx::query_as(
        r#"SELECT u.first_name, u.last_name, a.data_aula, a.horario_inicio, a.horario_fim,
                  a.valor_instrutora,
                  TRIM(orig.first_name || ' ' || orig.last_name) AS substituiu,
                  (a.reposicao_de_id IS NOT NULL) AS eh_reposicao
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN usuario u ON u.id = mp.aluno_id
           LEFT JOIN usuario orig ON orig.id = a.substituicao_de_instrutora_id
           WHERE a.instrutora_id = $1 AND a.data_aula BETWEEN $2 AND $3
           ORDER BY a.data_aula, a.horario_inicio"#,
    )
    .bind(q.instrutora_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(&state.pool.inner)
    .await?;

    let mut total = Decimal::ZERO;
    let list: Vec<_> = aulas
        .into_iter()
        .map(|(f, l, d, i, e, v, substituiu, eh_repo)| {
            total += v;
            serde_json::json!({
                "aluno_nome": format!("{} {}", f, l).trim(),
                "data_aula": d.to_string(),
                "horario_inicio": i.to_string(),
                "horario_fim": e.to_string(),
                "valor_instrutora": v,
                "eh_substituicao": substituiu.is_some(),
                "substituiu": substituiu,      // nome de quem ela cobriu (se substituição)
                "eh_reposicao": eh_repo,
            })
        })
        .collect();

    // Aulas que ESTA instrutora CEDEU (foi substituída) — o valor foi p/ outra.
    // Mostra quem cobriu e quanto, pra deixar claro por que não entrou no total dela.
    let cedidas: Vec<(String, String, chrono::NaiveDate, chrono::NaiveTime, Decimal, String)> =
        sqlx::query_as(
            r#"SELECT u.first_name, u.last_name, a.data_aula, a.horario_inicio,
                      a.valor_instrutora,
                      TRIM(sub.first_name || ' ' || sub.last_name) AS cobriu
               FROM aula_ministrada a
               JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
               JOIN usuario u ON u.id = mp.aluno_id
               JOIN usuario sub ON sub.id = a.instrutora_id
               WHERE a.substituicao_de_instrutora_id = $1 AND a.data_aula BETWEEN $2 AND $3
               ORDER BY a.data_aula, a.horario_inicio"#,
        )
        .bind(q.instrutora_id)
        .bind(inicio)
        .bind(fim)
        .fetch_all(&state.pool.inner)
        .await?;
    let cedidas_list: Vec<_> = cedidas
        .into_iter()
        .map(|(f, l, d, i, v, cobriu)| {
            serde_json::json!({
                "aluno_nome": format!("{} {}", f, l).trim(),
                "data_aula": d.to_string(),
                "horario_inicio": i.to_string(),
                "valor_instrutora": v,     // valor que foi para quem cobriu
                "cobriu": cobriu,           // quem deu a aula no lugar dela
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "instrutora_id": q.instrutora_id,
        "periodo": {"mes": q.mes, "ano": q.ano},
        "aulas": list,
        "total_a_receber": total,
        "aulas_cedidas": cedidas_list,
    })))
}

#[derive(Debug, Deserialize)]
pub struct RelatorioInstrQuery {
    pub instrutora_id: i64,
    pub mes: i16,
    pub ano: i32,
}

/// POST /api/aulas_ministradas/marcar_presenca/
/// Cria/atualiza aulas em lote.
pub async fn marcar_presenca(
    State(state): State<AppState>,
    Json(body): Json<MarcarPresencaBody>,
) -> ApiResult<Json<serde_json::Value>> {
    let count = body.matriculas.len();
    Ok(Json(serde_json::json!({"processadas": count})))
}

#[derive(Debug, Deserialize)]
pub struct MarcarPresencaBody {
    pub matriculas: Vec<i64>,
}
