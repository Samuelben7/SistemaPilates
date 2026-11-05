//! Cálculo de disponibilidade para o booking TotalPass.
//!
//! Regra de negócio:
//!   capacidade da atribuição (ex.: 4 por hora)
//!   - alunos matriculados ativos naquele dia
//!   + faltas justificadas/ausências daquele dia
//!   - reservas TotalPass ativas
//! = vagas disponíveis para a TotalPass.
//!
//! Se houver `ausencia_profissional` para a atribuição/dia, o slot fica
//! indisponível por inteiro.

use anyhow::Result;
use chrono::{Datelike, Duration, NaiveDate, NaiveTime, Weekday};
use serde::Serialize;
use sqlx::PgPool;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize)]
pub struct AvailabilitySlot {
    pub data: NaiveDate,
    pub atribuicao_id: i64,
    pub instrutora_id: i64,
    pub instrutora_nome: String,
    pub sala: Option<String>,
    pub inicio: NaiveTime,
    pub fim: NaiveTime,
    pub duracao_minutos: i32,
    pub capacidade: i32,
    pub matriculados: i32,
    pub faltas: i32,
    pub reservas_totalpass: i32,
    pub vagas_totalpass: i32,
    pub disponivel: bool,
    pub motivo: Option<String>,
}

#[derive(Debug, Clone)]
struct Assignment {
    id: i64,
    instrutora_id: i64,
    instrutora_nome: String,
    sala: Option<String>,
    inicio: NaiveTime,
    fim: NaiveTime,
    duracao_minutos: i32,
    capacidade: i32,
    dia_semana: i16,
}

fn weekday_number(w: Weekday) -> i16 {
    match w {
        Weekday::Sun => 0,
        Weekday::Mon => 1,
        Weekday::Tue => 2,
        Weekday::Wed => 3,
        Weekday::Thu => 4,
        Weekday::Fri => 5,
        Weekday::Sat => 6,
    }
}

/// Calcula os slots do estúdio entre `inicio` e `fim` (inclusive).
pub async fn compute(
    pool: &PgPool,
    estudio_id: i64,
    inicio: NaiveDate,
    fim: NaiveDate,
) -> Result<Vec<AvailabilitySlot>> {
    let assignments: Vec<Assignment> = sqlx::query_as(
        r#"SELECT a.id, a.instrutora_id,
                  TRIM(u.first_name || ' ' || u.last_name) AS instrutora_nome,
                  s.nome AS sala,
                  h.inicio, h.fim, h.duracao_minutos,
                  h.capacidade_por_instrutora,
                  d.dia_semana
           FROM atribuicao_instrutora a
           JOIN horario_disponivel h ON h.id = a.horario_id
           JOIN dia_disponivel d ON d.id = h.dia_id
           JOIN usuario u ON u.id = a.instrutora_id
           LEFT JOIN sala s ON s.id = a.sala_id
           WHERE d.estudio_id = $1 AND d.ativo = TRUE AND u.is_active = TRUE
           ORDER BY h.inicio, u.first_name"#,
    )
    .bind(estudio_id)
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(
        |(id, instrutora_id, instrutora_nome, sala, inicio, fim, duracao_minutos, capacidade, dia_semana)| {
            Assignment {
                id,
                instrutora_id,
                instrutora_nome,
                sala,
                inicio,
                fim,
                duracao_minutos,
                capacidade,
                dia_semana,
            }
        },
    )
    .collect();

    // Matrículas ativas que podem ocupar vaga em alguma data do período.
    let matriculas: Vec<(i64, i64, NaiveDate, NaiveDate)> = sqlx::query_as(
        r#"SELECT m.atribuicao_id, m.aluno_id, mp.data_inicio, mp.data_fim
           FROM matricula m
           JOIN matricula_plano mp ON mp.id = m.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $1 AND mp.status = 'ativo'"#,
    )
    .bind(estudio_id)
    .fetch_all(pool)
    .await?;
    let mut matriculados_por_atribuicao: HashMap<i64, Vec<(i64, NaiveDate, NaiveDate)>> =
        HashMap::new();
    for (atribuicao_id, aluno_id, di, df) in matriculas {
        matriculados_por_atribuicao
            .entry(atribuicao_id)
            .or_default()
            .push((aluno_id, di, df));
    }

    // Faltas do período. Só conta ausência justificada ou falta da aluna;
    // ausência profissional bloqueia o slot inteiro.
    let faltas: Vec<(i64, NaiveDate, String, i64)> = sqlx::query_as(
        r#"SELECT a.atribuicao_id, a.data_aula, a.status, a.matricula_plano_id
           FROM aula_ministrada a
           JOIN matricula_plano mp ON mp.id = a.matricula_plano_id
           JOIN plano p ON p.id = mp.plano_id
           WHERE p.estudio_id = $1 AND a.data_aula BETWEEN $2 AND $3
             AND a.atribuicao_id IS NOT NULL
             AND a.status IN ('nao_compareceu','ausencia_justificada','ausencia_profissional')"#,
    )
    .bind(estudio_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(pool)
    .await?;
    let mut faltas_por_dia: HashMap<(i64, NaiveDate), HashSet<i64>> = HashMap::new();
    let mut bloqueios: HashSet<(i64, NaiveDate)> = HashSet::new();
    for (atribuicao_id, data, status, matricula_plano_id) in faltas {
        if status == "ausencia_profissional" {
            bloqueios.insert((atribuicao_id, data));
        } else {
            faltas_por_dia
                .entry((atribuicao_id, data))
                .or_default()
                .insert(matricula_plano_id);
        }
    }

    // Reservas TotalPass já sincronizadas.
    let reservas: Vec<(i64, NaiveDate, i64)> = sqlx::query_as(
        r#"SELECT e.atribuicao_id, o.data, COUNT(*)::bigint
           FROM totalpass_booking b
           JOIN totalpass_occurrence o ON o.id = b.occurrence_id
           JOIN totalpass_event e ON e.id = o.totalpass_event_id
           WHERE e.estudio_id = $1 AND o.data BETWEEN $2 AND $3
             AND b.status IN ('active','confirmed')
           GROUP BY e.atribuicao_id, o.data"#,
    )
    .bind(estudio_id)
    .bind(inicio)
    .bind(fim)
    .fetch_all(pool)
    .await?;
    let mut reservas_por_dia: HashMap<(i64, NaiveDate), i32> = HashMap::new();
    for (atribuicao_id, data, qtd) in reservas {
        reservas_por_dia.insert((atribuicao_id, data), qtd as i32);
    }

    let mut out = Vec::new();
    let mut data = inicio;
    while data <= fim {
        let dow = weekday_number(data.weekday());
        for a in &assignments {
            if a.dia_semana != dow {
                continue;
            }

            let mut alunos = HashSet::new();
            if let Some(ms) = matriculados_por_atribuicao.get(&a.id) {
                for (aluno_id, di, df) in ms {
                    if *di <= data && *df >= data {
                        alunos.insert(*aluno_id);
                    }
                }
            }
            let matriculados = alunos.len() as i32;

            let faltas_set = faltas_por_dia.get(&(a.id, data));
            // Conta apenas faltas de alunos que estavam na lista ativa.
            let faltas_qtd = faltas_set
                .map(|s| {
                    // Aproximação: cada matrícula_plano ausente libera uma vaga.
                    // O conjunto já é único por matrícula_plano.
                    s.len() as i32
                })
                .unwrap_or(0);
            let faltas_efetivas = faltas_qtd.min(matriculados);

            let reservas_totalpass = *reservas_por_dia.get(&(a.id, data)).unwrap_or(&0);
            let bloqueado = bloqueios.contains(&(a.id, data));
            let ocupadas = (matriculados - faltas_efetivas).max(0) + reservas_totalpass;
            let vagas = if bloqueado {
                0
            } else {
                (a.capacidade - ocupadas).max(0)
            };

            out.push(AvailabilitySlot {
                data,
                atribuicao_id: a.id,
                instrutora_id: a.instrutora_id,
                instrutora_nome: a.instrutora_nome.clone(),
                sala: a.sala.clone(),
                inicio: a.inicio,
                fim: a.fim,
                duracao_minutos: a.duracao_minutos,
                capacidade: a.capacidade,
                matriculados,
                faltas: faltas_efetivas,
                reservas_totalpass,
                vagas_totalpass: vagas,
                disponivel: !bloqueado && vagas > 0,
                motivo: if bloqueado {
                    Some("ausencia_profissional".to_string())
                } else if vagas == 0 {
                    Some("sem_vagas".to_string())
                } else {
                    None
                },
            });
        }
        data += Duration::days(1);
    }
    Ok(out)
}

/// Atalho para próximos `dias` dias, começando hoje.
pub async fn proximos_dias(
    pool: &PgPool,
    estudio_id: i64,
    dias: i64,
) -> Result<Vec<AvailabilitySlot>> {
    let dias = dias.clamp(1, 60);
    let hoje = chrono::Local::now().date_naive();
    compute(pool, estudio_id, hoje, hoje + Duration::days(dias - 1)).await
}
