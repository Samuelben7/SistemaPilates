//! Handlers de Financeiro (dashboard, resumo, relatório).

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{Datelike, NaiveDate};
use rust_decimal::prelude::ToPrimitive;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{errors::ApiResult, state::AppState};

#[derive(Debug, Deserialize)]
pub struct DashboardQuery {
    pub mes: Option<i32>,
    pub ano: Option<i32>,
    pub instrutora_id: Option<i64>,
}

/// GET /api/financeiro/dashboard/
/// Resumo financeiro agregado para estúdio/instrutora.
pub async fn dashboard(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Query(q): Query<DashboardQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let now = chrono::Utc::now();
    let mes = q.mes.unwrap_or(now.month() as i32);
    let ano = q.ano.unwrap_or(now.year());
    let (inicio, fim) = mes_para_range(mes, ano);

    // TENANCY: escopa TUDO ao estúdio da dona (senão soma dados de outros estúdios).
    let estudio_id: i64 =
        sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
            .bind(user.user_id)
            .fetch_optional(&state.pool.inner)
            .await?
            .unwrap_or(0);

    // Total aulas do estúdio (filtrado por instrutora se aplicável)
    let total_aulas: (i64,) = sqlx::query_as(
        r#"SELECT COUNT(*) FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE a.data_aula BETWEEN $1 AND $2 AND p.estudio_id = $3
             AND ($4::BIGINT IS NULL OR a.instrutora_id = $4)"#,
    )
    .bind(inicio)
    .bind(fim)
    .bind(estudio_id)
    .bind(q.instrutora_id)
    .fetch_one(&state.pool.inner)
    .await?;

    // Totalizadores por status (do estúdio)
    let status_counts: Vec<(String, i64, Decimal)> = sqlx::query_as(
        r#"SELECT a.status,
                  COUNT(*),
                  COALESCE(SUM(a.valor_instrutora), 0)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE a.data_aula BETWEEN $1 AND $2 AND p.estudio_id = $3
             AND ($4::BIGINT IS NULL OR a.instrutora_id = $4)
           GROUP BY a.status"#,
    )
    .bind(inicio)
    .bind(fim)
    .bind(estudio_id)
    .bind(q.instrutora_id)
    .fetch_all(&state.pool.inner)
    .await?;

    let mut finalizadas = 0i64;
    let mut nao_compareceu = 0i64;
    let mut aguardando = 0i64;
    let mut ausencia_justificada = 0i64;
    let mut ausencia_profissional = 0i64;
    let mut total_valor = Decimal::ZERO;
    for (s, count, valor) in status_counts {
        match s.as_str() {
            "finalizada" => {
                finalizadas = count;
                total_valor += valor;
            }
            "nao_compareceu" => nao_compareceu = count,
            "aguardando" => aguardando = count,
            "ausencia_justificada" => ausencia_justificada = count,
            "ausencia_profissional" => ausencia_profissional = count,
            _ => {}
        }
    }

    // Instrutoras do estúdio (resumo)
    let instrutoras: Vec<(i64, String, String, Decimal, i64, Option<String>, Option<i64>, Option<Decimal>, Option<Decimal>)> = sqlx::query_as(
        r#"SELECT u.id, u.first_name, u.last_name,
                  COALESCE(SUM(a.valor_instrutora) FILTER (WHERE a.status IN ('finalizada','nao_compareceu')
                    AND a.data_aula BETWEEN $1 AND $2), 0)
                  + COALESCE((SELECT SUM(t.valor_instrutora) FROM totalpass_checkin t
                      WHERE t.instrutora_id = u.id AND t.status = 'confirmado'
                        AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $1 AND $2), 0)
                    AS total_pagar,
                  COUNT(a.id) FILTER (WHERE a.status IN ('finalizada','nao_compareceu')
                    AND a.data_aula BETWEEN $1 AND $2)
                  + COALESCE((SELECT COUNT(*) FROM totalpass_checkin t
                      WHERE t.instrutora_id = u.id AND t.status = 'confirmado'
                        AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $1 AND $2), 0)
                    AS total_aulas,
                  u.foto_perfil,
                  (SELECT c.id FROM contrato_instrutora c
                     WHERE c.instrutora_id = u.id AND c.estudio_id = $3 AND c.ativo = TRUE
                     ORDER BY c.data_inicio DESC LIMIT 1) AS contrato_id,
                  (SELECT c.percentual_pagamento FROM contrato_instrutora c
                     WHERE c.instrutora_id = u.id AND c.estudio_id = $3 AND c.ativo = TRUE
                     ORDER BY c.data_inicio DESC LIMIT 1) AS percentual,
                  (SELECT c.percentual_totalpass FROM contrato_instrutora c
                     WHERE c.instrutora_id = u.id AND c.estudio_id = $3 AND c.ativo = TRUE
                     ORDER BY c.data_inicio DESC LIMIT 1) AS percentual_totalpass
           FROM usuario u
           JOIN estudio_instrutora ei ON ei.instrutora_id = u.id AND ei.estudio_id = $3
           LEFT JOIN aula_ministrada a ON a.instrutora_id = u.id
             AND a.matricula_plano_id IN (
               SELECT mp.id FROM matricula_plano mp
               JOIN plano p ON p.id = mp.plano_id WHERE p.estudio_id = $3
             )
           WHERE u.tipo = 'instrutora'
           GROUP BY u.id
           ORDER BY u.first_name"#,
    )
    .bind(inicio)
    .bind(fim)
    .bind(estudio_id)
    .fetch_all(&state.pool.inner)
    .await?;
    let instrutoras_json: Vec<_> = instrutoras
        .into_iter()
        .map(|(id, first, last, valor, n, foto, contrato_id, percentual, percentual_totalpass)| {
            // Aliases p/ compat com o frontend (Django-shape): id/nome/total_aulas/valor_a_receber
            let nome = format!("{} {}", first, last).trim().to_string();
            serde_json::json!({
                "id": id,
                "instrutora_id": id,
                "nome": nome.clone(),
                "instrutora_nome": nome,
                "total_aulas": n,
                "total_aulas_pagas": n,
                "valor_a_receber": valor,
                "percentual": percentual,
                "percentual_totalpass": percentual_totalpass,
                "contrato_id": contrato_id,
                "foto_url": foto,
                "valor_total": valor,
            })
        })
        .collect();

    // Receita pelo VALOR TOTAL da matrícula no mês em que foi criada/renovada.
    // A aula em si não gera receita; ela só gera custo de instrutora. Assim,
    // falta não reposta continua sendo receita do estúdio.
    let valor_entradas: Decimal = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(mp.valor_pago), 0)
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $3
             AND (mp.criado_em AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $1 AND $2"#,
    )
    .bind(inicio)
    .bind(fim)
    .bind(estudio_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(Decimal::ZERO);

    // Custo das instrutoras continua por aula efetivamente dada.
    let (valor_instrutoras_pagar, aulas_dadas): (Decimal, i64) = sqlx::query_as(
        r#"SELECT COALESCE(SUM(a.valor_instrutora),0), COUNT(*)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE a.data_aula BETWEEN $1 AND $2 AND a.aula_dada = TRUE AND p.estudio_id = $3"#,
    )
    .bind(inicio)
    .bind(fim)
    .bind(estudio_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or((Decimal::ZERO, 0));

    let lucro_estudio = valor_entradas - valor_instrutoras_pagar;
    let media_por_aula = if aulas_dadas > 0 {
        valor_entradas / Decimal::from(aulas_dadas)
    } else {
        Decimal::ZERO
    };

    let total_matriculas: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE mp.status = 'ativo' AND p.estudio_id = $1"#,
    )
    .bind(estudio_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or(0);

    // Gráfico mensal (12 meses do ano) — do estúdio. Inclui a contagem de aulas
    // dadas por mês, pra o frontend calcular a média anual (soma dos meses).
    let receitas_mensais: Vec<(i32, Decimal)> = sqlx::query_as(
        r#"SELECT EXTRACT(MONTH FROM (mp.criado_em AT TIME ZONE 'America/Sao_Paulo'))::int,
                  COALESCE(SUM(mp.valor_pago), 0)
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $1
             AND EXTRACT(YEAR FROM (mp.criado_em AT TIME ZONE 'America/Sao_Paulo')) = $2
           GROUP BY 1"#,
    )
    .bind(estudio_id)
    .bind(ano)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    let custos_mensais: Vec<(i32, Decimal, i64)> = sqlx::query_as(
        r#"SELECT EXTRACT(MONTH FROM a.data_aula)::int,
                  COALESCE(SUM(a.valor_instrutora),0), COUNT(*)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE EXTRACT(YEAR FROM a.data_aula) = $1 AND a.aula_dada = TRUE AND p.estudio_id = $2
           GROUP BY 1"#,
    )
    .bind(ano)
    .bind(estudio_id)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();

    struct MonthAgg { entradas: Decimal, instrutoras: Decimal, aulas: i64 }
    let mut mensais_map = std::collections::HashMap::<i32, MonthAgg>::new();
    for (m, v) in receitas_mensais {
        mensais_map.entry(m).or_insert(MonthAgg { entradas: Decimal::ZERO, instrutoras: Decimal::ZERO, aulas: 0 }).entradas += v;
    }
    for (m, v, qtd) in custos_mensais {
        let e = mensais_map.entry(m).or_insert(MonthAgg { entradas: Decimal::ZERO, instrutoras: Decimal::ZERO, aulas: 0 });
        e.instrutoras += v;
        e.aulas += qtd;
    }
    let meses_nomes = [
        "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez",
    ];
    let grafico_mensal: Vec<_> = (1..=12)
        .map(|m| {
            let (ent, ins, qtd) = mensais_map
                .get(&m)
                .map(|a| (a.entradas, a.instrutoras, a.aulas))
                .unwrap_or((Decimal::ZERO, Decimal::ZERO, 0));
            serde_json::json!({
                "mes": meses_nomes[(m - 1) as usize],
                "valor_entradas": ent.to_f64().unwrap_or(0.0),
                "valor_instrutora": ins.to_f64().unwrap_or(0.0),
                "aulas": qtd,
            })
        })
        .collect();

    let grafico_pizza = serde_json::json!([
        {"nome": "Lucro Estúdio", "valor": lucro_estudio.to_f64().unwrap_or(0.0), "cor": "#34c759"},
        {"nome": "Instrutoras", "valor": valor_instrutoras_pagar.to_f64().unwrap_or(0.0), "cor": "#8b3dff"},
    ]);

    // Resumo anual (ano inteiro) — do estúdio, respeitando o filtro de instrutora.
    // total_aulas = todas as aulas do ano; aulas_dadas/entradas = só as com aula_dada.
    let (ano_entradas,): (Decimal,) = sqlx::query_as(
        r#"SELECT COALESCE(SUM(mp.valor_pago), 0)
           FROM matricula_plano mp
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $1
             AND EXTRACT(YEAR FROM (mp.criado_em AT TIME ZONE 'America/Sao_Paulo')) = $2"#,
    )
    .bind(estudio_id)
    .bind(ano)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or((Decimal::ZERO,));

    let (ano_instrutoras, ano_aulas_dadas, ano_total_aulas): (Decimal, i64, i64) = sqlx::query_as(
        r#"SELECT
             COALESCE(SUM(a.valor_instrutora) FILTER (WHERE a.aula_dada = TRUE), 0),
             COUNT(*) FILTER (WHERE a.aula_dada = TRUE),
             COUNT(*)
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE EXTRACT(YEAR FROM a.data_aula) = $1 AND p.estudio_id = $2
             AND ($3::BIGINT IS NULL OR a.instrutora_id = $3)"#,
    )
    .bind(ano)
    .bind(estudio_id)
    .bind(q.instrutora_id)
    .fetch_one(&state.pool.inner)
    .await
    .unwrap_or((Decimal::ZERO, 0, 0));
    let ano_lucro = ano_entradas - ano_instrutoras;
    let ano_media = if ano_aulas_dadas > 0 {
        ano_entradas / Decimal::from(ano_aulas_dadas)
    } else {
        Decimal::ZERO
    };

    Ok(Json(serde_json::json!({
        "periodo": {"mes": mes, "ano": ano},
        "resumo_ano": {
            "total_aulas": ano_total_aulas,
            "aulas_dadas": ano_aulas_dadas,
            "valor_entradas": ano_entradas,
            "valor_instrutoras": ano_instrutoras,
            "lucro_estudio": ano_lucro,
            "media_por_aula": ano_media,
            "valor_aulas_dadas": ano_entradas,
        },
        "resumo_mes": {
            "total_aulas": total_aulas.0,
            "finalizadas": finalizadas,
            "nao_compareceu": nao_compareceu,
            "aguardando": aguardando,
            "ausencia_justificada": ausencia_justificada,
            "ausencia_profissional": ausencia_profissional,
            "valor_entradas": valor_entradas,
            "valor_instrutoras": valor_instrutoras_pagar,
            "lucro_estudio": lucro_estudio,
            "media_por_aula": media_por_aula,
            "valor_aulas_dadas": valor_entradas,
            "total_matriculas": total_matriculas,
        },
        "valor_total_pagar": total_valor,
        "graficos": {
            "pizza": grafico_pizza,
            "mensal": grafico_mensal,
        },
        "instrutoras": instrutoras_json,
    })))
}

#[derive(Debug, Deserialize)]
pub struct ResumoQuery {
    pub mes: Option<i32>,
    pub ano: Option<i32>,
}

/// Competência padrão da folha para uma instrutora: usa o dia_pagamento do
/// estúdio dela. Ex.: dia 30 → mês corrente; dia 1/5 → mês anterior.
async fn competencia_padrao_instrutora(state: &AppState, instrutora_id: i64) -> (i32, i32) {
    let dia: Option<i16> = sqlx::query_scalar(
        r#"SELECT e.dia_pagamento
           FROM estudio e
           JOIN estudio_instrutora ei ON ei.estudio_id = e.id
           WHERE ei.instrutora_id = $1
           ORDER BY e.id LIMIT 1"#,
    )
    .bind(instrutora_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    let hoje = (chrono::Utc::now() - chrono::Duration::hours(3)).date_naive();
    match dia {
        Some(dia) => {
            let (ano, mes) = services::pagamento_periodo::competencia(hoje, dia);
            (mes as i32, ano)
        }
        None => (hoje.month() as i32, hoje.year()),
    }
}

/// GET /api/financeiro/meu-resumo/?instrutora_id=N
/// Variante que recebe `instrutora_id` via query param (compat com frontend).
pub async fn meu_resumo(
    State(state): State<AppState>,
    Query(q): Query<MeuResumoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let instrutora_id = q.instrutora_id.unwrap_or(0);
    let (mes, ano) = match (q.mes, q.ano) {
        (Some(mes), Some(ano)) => (mes, ano),
        _ => {
            let (mes, ano) = competencia_padrao_instrutora(&state, instrutora_id).await;
            (q.mes.unwrap_or(mes), q.ano.unwrap_or(ano))
        }
    };
    resumo_instrutora(&state, instrutora_id, mes, ano).await
}

#[derive(Debug, Deserialize)]
pub struct MeuResumoQuery {
    pub instrutora_id: Option<i64>,
    pub mes: Option<i32>,
    pub ano: Option<i32>,
}

pub async fn resumo(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(instrutora_id): Path<i64>,
    Query(q): Query<ResumoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let now = chrono::Utc::now();
    let mes = q.mes.unwrap_or(now.month() as i32);
    let ano = q.ano.unwrap_or(now.year());
    resumo_instrutora(&state, instrutora_id, mes, ano).await
}

async fn resumo_instrutora(
    state: &AppState,
    instrutora_id: i64,
    mes: i32,
    ano: i32,
) -> ApiResult<Json<serde_json::Value>> {
    let (inicio, fim) = mes_para_range(mes, ano);

    let aulas: Vec<(String, i64, Decimal)> = sqlx::query_as(
        r#"SELECT status, COUNT(*), COALESCE(SUM(valor_instrutora), 0)
           FROM aula_ministrada
           WHERE instrutora_id = $1 AND data_aula BETWEEN $2 AND $3
           GROUP BY status"#,
    )
    .bind(instrutora_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(&state.pool.inner)
    .await?;

    let mut finalizadas = 0i64;
    let mut nao_compareceu = 0i64;
    let mut valor_a_receber = Decimal::ZERO;
    for (s, n, v) in &aulas {
        match s.as_str() {
            "finalizada" => {
                finalizadas = *n;
                valor_a_receber += v;
            }
            "nao_compareceu" => {
                nao_compareceu = *n;
                valor_a_receber += v;
            }
            _ => {}
        }
    }
    let total = aulas.iter().map(|(_, n, _)| *n).sum::<i64>();

    Ok(Json(serde_json::json!({
        "instrutora_id": instrutora_id,
        "periodo": {"mes": mes, "ano": ano},
        "resumo": {
            "total_aulas": total,
            "finalizadas": finalizadas,
            "nao_compareceu": nao_compareceu,
            "valor_a_receber": valor_a_receber,
        }
    })))
}

/// GET /api/financeiro/relatorio-mensal/{id}/
pub async fn relatorio_mensal(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(instrutora_id): Path<i64>,
    Query(q): Query<ResumoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let now = chrono::Utc::now();
    let mes = q.mes.unwrap_or(now.month() as i32);
    let ano = q.ano.unwrap_or(now.year());
    relatorio_instrutora(&state, instrutora_id, mes, ano).await
}

/// GET /api/financeiro/meu-relatorio/?instrutora_id=N
pub async fn meu_relatorio(
    State(state): State<AppState>,
    Query(q): Query<MeuResumoQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let instrutora_id = q.instrutora_id.unwrap_or(0);
    let (mes, ano) = match (q.mes, q.ano) {
        (Some(mes), Some(ano)) => (mes, ano),
        _ => {
            let (mes, ano) = competencia_padrao_instrutora(&state, instrutora_id).await;
            (q.mes.unwrap_or(mes), q.ano.unwrap_or(ano))
        }
    };
    relatorio_instrutora(&state, instrutora_id, mes, ano).await
}

fn mes_nome(mes: i32) -> &'static str {
    match mes {
        1 => "Janeiro",
        2 => "Fevereiro",
        3 => "Março",
        4 => "Abril",
        5 => "Maio",
        6 => "Junho",
        7 => "Julho",
        8 => "Agosto",
        9 => "Setembro",
        10 => "Outubro",
        11 => "Novembro",
        12 => "Dezembro",
        _ => "",
    }
}

async fn relatorio_instrutora(
    state: &AppState,
    instrutora_id: i64,
    mes: i32,
    ano: i32,
) -> ApiResult<Json<serde_json::Value>> {
    let (inicio, fim) = mes_para_range(mes, ano);

    #[allow(clippy::type_complexity)]
    let aulas: Vec<(
        chrono::NaiveDate,
        chrono::NaiveTime,
        chrono::NaiveTime,
        String,
        Decimal,
        Option<String>,
        String,
        Decimal,
        Decimal,
        bool,
        Decimal,          // valor_total do plano (valor cheio)
        Option<String>,   // substituiu (nome de quem ela cobriu)
    )> = sqlx::query_as(
        r#"SELECT a.data_aula, a.horario_inicio, a.horario_fim, a.status,
                  a.valor_instrutora, u.first_name || ' ' || u.last_name AS aluno_nome,
                  p.nome, a.valor_aula, a.percentual_aplicado,
                  (a.reposicao_de_id IS NOT NULL) AS eh_reposicao,
                  p.valor_total,
                  TRIM(orig.first_name || ' ' || orig.last_name) AS substituiu
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN usuario u ON u.id = mp.aluno_id
           JOIN plano p ON p.id = mp.plano_id
           LEFT JOIN usuario orig ON orig.id = a.substituicao_de_instrutora_id
           WHERE a.instrutora_id = $1 AND a.data_aula BETWEEN $2 AND $3
           ORDER BY a.data_aula, a.horario_inicio"#,
    )
    .bind(instrutora_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(&state.pool.inner)
    .await?;

    // Lista plana de aulas (formato Django) + agrupamento por dia (compat)
    let mut por_dia: std::collections::BTreeMap<chrono::NaiveDate, Vec<serde_json::Value>> =
        std::collections::BTreeMap::new();
    let mut aulas_flat: Vec<serde_json::Value> = Vec::new();
    let mut total = Decimal::ZERO;
    let mut qtd_reposicoes = 0i64;
    let mut total_reposicoes = Decimal::ZERO;
    for (data, ini, fim, status, valor, aluno, plano_nome, valor_aula, perc, eh_reposicao, valor_plano, substituiu) in &aulas {
        total += valor;
        if *eh_reposicao {
            qtd_reposicoes += 1;
            total_reposicoes += valor;
        }
        let tipo = if *eh_reposicao {
            "Reposição"
        } else if substituiu.is_some() {
            "Substituição"
        } else {
            "Regular"
        };
        let (status_label, motivo) =
            status_motivo(status.as_str(), *eh_reposicao, substituiu.is_some());
        aulas_flat.push(serde_json::json!({
            "data": data.to_string(),
            "horario_inicio": ini.to_string(),
            "horario_fim": fim.to_string(),
            "aluno_nome": aluno,
            "status": status,
            "valor_instrutora": valor,
            "plano_nome": plano_nome,
            "plano": plano_nome,
            "valor_plano": valor_plano,
            "valor_aula": valor_aula,
            "percentual": perc,
            "reposicao": eh_reposicao,
            "eh_substituicao": substituiu.is_some(),
            "substituiu": substituiu,
            "tipo_aula": tipo,
            "status_label": status_label,
            "motivo": motivo,
            "motivo_valor": if *eh_reposicao {
                "Reposição ministrada — valor pago à instrutora"
            } else if substituiu.is_some() {
                "Substituição — valor pago à instrutora que cobriu"
            } else if status.as_str() == "finalizada" {
                "Aula realizada — valor pago"
            } else {
                motivo
            },
        }));
        por_dia
            .entry(*data)
            .or_default()
            .push(serde_json::json!({
                "horario_inicio": ini.to_string(),
                "horario_fim": fim.to_string(),
                "aluno_nome": aluno,
                "status": status,
                "valor_instrutora": valor,
                "reposicao": eh_reposicao,
                "tipo_aula": if *eh_reposicao { "Reposição" } else { "Regular" },
            }));
    }

    // Check-ins TotalPass vinculados a esta instrutora. São receita/repasse
    // separado da aula regular, mas entram no relatório e na folha dela.
    let totalpass: Vec<(
        chrono::NaiveDate,
        chrono::NaiveTime,
        Option<String>,
        String,
        Decimal,
        Decimal,
        Decimal,
    )> = sqlx::query_as(
        r#"SELECT (started_at AT TIME ZONE 'America/Sao_Paulo')::date,
                  (started_at AT TIME ZONE 'America/Sao_Paulo')::time,
                  user_nome, plan_code, valor_repasse,
                  percentual_instrutora, valor_instrutora
           FROM totalpass_checkin
           WHERE instrutora_id = $1 AND status = 'confirmado'
             AND (started_at AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN $2 AND $3
           ORDER BY started_at"#,
    )
    .bind(instrutora_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(&state.pool.inner)
    .await
    .unwrap_or_default();
    let total_totalpass = totalpass.iter().map(|r| r.6).sum::<Decimal>();
    for (data, hora, aluno, plan_code, repasse, percentual, valor_instrutora) in &totalpass {
        total += *valor_instrutora;
        aulas_flat.push(serde_json::json!({
            "data": data.to_string(),
            "horario_inicio": hora.to_string(),
            "horario_fim": hora.to_string(),
            "aluno_nome": aluno.clone().unwrap_or_else(|| "Aluno TotalPass".to_string()),
            "status": "finalizada",
            "valor_instrutora": valor_instrutora,
            "plano_nome": format!("TotalPass - {}", plan_code),
            "plano": format!("TotalPass - {}", plan_code),
            "valor_plano": repasse,
            "valor_aula": repasse,
            "percentual": percentual,
            "reposicao": false,
            "eh_substituicao": false,
            "substituiu": null,
            "tipo_aula": "TotalPass",
            "status_label": "TotalPass",
            "motivo": "Check-in TotalPass — repasse da plataforma",
            "motivo_valor": format!(
                "Repasse R$ {} × {}% = R$ {}",
                repasse, percentual, valor_instrutora
            ),
        }));
    }

    let detalhamento: Vec<_> = por_dia
        .into_iter()
        .map(|(data, aulas)| serde_json::json!({"data": data.to_string(), "aulas": aulas}))
        .collect();

    // Dados da instrutora (nome + foto)
    let instr: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT first_name, last_name, foto_perfil FROM usuario WHERE id = $1",
    )
    .bind(instrutora_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    let (instr_nome, instr_foto) = match instr {
        Some((f, l, foto)) => (format!("{} {}", f, l).trim().to_string(), foto),
        None => (String::new(), None),
    };

    // Estúdio vinculado à instrutora
    let est: Option<(String, Option<String>)> = sqlx::query_as(
        r#"SELECT e.nome, e.logo FROM estudio e
           JOIN estudio_instrutora ei ON ei.estudio_id = e.id
           WHERE ei.instrutora_id = $1 LIMIT 1"#,
    )
    .bind(instrutora_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    let (est_nome, est_logo) = match est {
        Some((n, l)) => (n, l),
        None => (String::new(), None),
    };

    // Percentuais vigentes da instrutora (contrato ativo).
    let instr_percentuais: Option<(Decimal, Decimal)> = sqlx::query_as(
        r#"SELECT percentual_pagamento, percentual_totalpass FROM contrato_instrutora
           WHERE instrutora_id = $1 AND ativo = TRUE
           ORDER BY data_inicio DESC LIMIT 1"#,
    )
    .bind(instrutora_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();
    let (instr_percentual, instr_percentual_totalpass) = match instr_percentuais {
        Some((regular, totalpass)) => (Some(regular), Some(totalpass)),
        None => (None, None),
    };

    // Aulas que ELA CEDEU (foi substituída) — o valor foi p/ quem cobriu (zero pra ela).
    let cedidas: Vec<(chrono::NaiveDate, chrono::NaiveTime, String, Decimal, String)> =
        sqlx::query_as(
            r#"SELECT a.data_aula, a.horario_inicio,
                      u.first_name || ' ' || u.last_name AS aluno_nome,
                      a.valor_instrutora,
                      TRIM(sub.first_name || ' ' || sub.last_name) AS cobriu
               FROM aula_ministrada a
               JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
               JOIN usuario u ON u.id = mp.aluno_id
               JOIN usuario sub ON sub.id = a.instrutora_id
               WHERE a.substituicao_de_instrutora_id = $1 AND a.data_aula BETWEEN $2 AND $3
               ORDER BY a.data_aula, a.horario_inicio"#,
        )
        .bind(instrutora_id)
        .bind(inicio)
        .bind(fim)
        .fetch_all(&state.pool.inner)
        .await?;
    let cedidas_json: Vec<_> = cedidas
        .into_iter()
        .map(|(d, i, aluno, v, cobriu)| {
            serde_json::json!({
                "data": d.to_string(),
                "horario_inicio": i.to_string(),
                "aluno_nome": aluno,
                "valor_instrutora": v, // valor que foi p/ quem cobriu
                "cobriu": cobriu,
                "status_label": "Aula cedida",
                "motivo": "Aula cedida — valor pago à instrutora substituta",
                "motivo_valor": "R$ 0,00 para você; valor pago à substituta",
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        // Formato Django (usado pelo frontend)
        "estudio": { "nome": est_nome, "logo_url": est_logo },
        "instrutora": {
            "id": instrutora_id,
            "nome": instr_nome,
            "foto_url": instr_foto,
            "percentual": instr_percentual,
            "percentual_totalpass": instr_percentual_totalpass
        },
        "aulas_cedidas": cedidas_json,
        "periodo": {"mes": mes, "ano": ano, "mes_nome": mes_nome(mes)},
        "aulas": aulas_flat,
        "resumo": {
            "total_aulas": aulas_flat.len(),
            "total_valor": total,
            "qtd_reposicoes": qtd_reposicoes,
            "valor_reposicoes": total_reposicoes,
            "total_totalpass": totalpass.len(),
            "valor_totalpass": total_totalpass,
        },
        "reposicoes": {
            "quantidade": qtd_reposicoes,
            "valor": total_reposicoes,
            "observacao": "Reposições são pagas à instrutora que ministrou a aula.",
        },
        // Campos antigos (compat)
        "instrutora_id": instrutora_id,
        "gerado_em": chrono::Utc::now(),
        "titulo": "Relatório Mensal",
        "total_aulas": aulas_flat.len(),
        "valor_total": total,
        "detalhamento": detalhamento,
    })))
}

fn status_motivo(status: &str, reposicao: bool, substituicao: bool) -> (&'static str, &'static str) {
    match status {
        "finalizada" if reposicao => ("Reposição", "Reposição ministrada — valor pago"),
        "finalizada" if substituicao => ("Substituição", "Substituição — aula coberta — valor pago"),
        "finalizada" => ("Realizada", "Aula realizada — valor pago"),
        "nao_compareceu" => ("Falta da aluna", "Aluna faltou — valor não pago"),
        "ausencia_justificada" => (
            "Falta justificada",
            "Falta justificada da aluna — valor não pago",
        ),
        "ausencia_profissional" => (
            "Falta da instrutora",
            "Instrutora faltou — valor não pago",
        ),
        "confirmado" => ("Confirmada", "Presença confirmada — aguardando finalização"),
        "aguardando" => ("Aguardando", "Aula aguardando finalização"),
        _ => ("Não realizada", "Aula não realizada — valor não pago"),
    }
}

fn mes_para_range(mes: i32, ano: i32) -> (NaiveDate, NaiveDate) {
    let inicio = NaiveDate::from_ymd_opt(ano, mes as u32, 1).unwrap();
    let fim = if mes == 12 {
        NaiveDate::from_ymd_opt(ano + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(ano, mes as u32 + 1, 1).unwrap()
    }
    .pred_opt()
    .unwrap_or(inicio);
    (inicio, fim)
}
