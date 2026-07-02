//! AgendaService — criação de dia + horário com validação de sobreposição.

use anyhow::{anyhow, Result};
use chrono::NaiveTime;
use db::{
    repos::{dia_repo::DiaRepo, horario_repo::HorarioRepo, Repository},
    DbPool,
};
use pilates_core::domain::{horario_disponivel::HorarioDisponivel, status::DiaSemana};

pub struct AgendaService;

impl AgendaService {
    /// Cria dia da semana (idempotente: retorna id existente se já criado).
    pub async fn upsert_dia(
        pool: &DbPool,
        estudio_id: i64,
        dia: DiaSemana,
    ) -> Result<i64> {
        let repo = DiaRepo::new(pool.inner.clone());
        if let Some(existente) = repo.find_ativo(estudio_id, dia.0 as i16).await? {
            return Ok(existente.id);
        }
        let novo = db::schema::DbDiaDisponivel {
            id: 0,
            estudio_id,
            dia_semana: dia.0 as i16,
            ativo: true,
        };
        let created = repo.create(&novo).await?;
        Ok(created.id)
    }

    /// Cria horário com validação de sobreposição (replica `clean()` do Django).
    pub async fn create_horario(
        pool: &DbPool,
        dia_id: i64,
        inicio: NaiveTime,
        fim: NaiveTime,
        duracao_minutos: i32,
        capacidade: i32,
    ) -> Result<i64> {
        let h = HorarioDisponivel::new(dia_id, inicio, fim, duracao_minutos, capacidade);
        h.validate_estrutura().map_err(|e| anyhow!(e))?;

        let repo = HorarioRepo::new(pool.inner.clone());
        let overlaps = repo.find_overlap(dia_id, inicio, fim, None).await?;
        if !overlaps.is_empty() {
            return Err(anyhow!(
                "Horário sobrepõe com existente (id={})",
                overlaps[0].id
            ));
        }

        let db_h = db::schema::DbHorarioDisponivel {
            id: 0,
            dia_id,
            inicio,
            fim,
            duracao_minutos,
            capacidade_por_instrutora: capacidade,
        };
        let created = repo.create(&db_h).await?;
        Ok(created.id)
    }
}
