//! HorarioDisponivelRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbHorarioDisponivel;

pub struct HorarioRepo {
    ctx: RepoCtx,
}

impl HorarioRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_dia(&self, dia_id: i64) -> Result<Vec<DbHorarioDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbHorarioDisponivel>(
            "SELECT * FROM horario_disponivel WHERE dia_id = $1 ORDER BY inicio",
        )
        .bind(dia_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Detecta sobreposição com outros horários do mesmo dia (excluindo self).
    pub async fn find_overlap(
        &self,
        dia_id: i64,
        inicio: chrono::NaiveTime,
        fim: chrono::NaiveTime,
        exclude_id: Option<i64>,
    ) -> Result<Vec<DbHorarioDisponivel>, sqlx::Error> {
        let q = if let Some(eid) = exclude_id {
            sqlx::query_as::<_, DbHorarioDisponivel>(
                "SELECT * FROM horario_disponivel
                 WHERE dia_id = $1 AND id != $4
                   AND inicio < $3 AND fim > $2",
            )
            .bind(dia_id)
            .bind(inicio)
            .bind(fim)
            .bind(eid)
        } else {
            sqlx::query_as::<_, DbHorarioDisponivel>(
                "SELECT * FROM horario_disponivel
                 WHERE dia_id = $1 AND inicio < $3 AND fim > $2",
            )
            .bind(dia_id)
            .bind(inicio)
            .bind(fim)
        };
        q.fetch_all(&self.ctx.pool).await
    }
}

#[async_trait]
impl Repository<DbHorarioDisponivel, i64> for HorarioRepo {
    async fn find(&self, id: i64) -> Result<Option<DbHorarioDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbHorarioDisponivel>("SELECT * FROM horario_disponivel WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbHorarioDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbHorarioDisponivel>("SELECT * FROM horario_disponivel LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, h: &DbHorarioDisponivel) -> Result<DbHorarioDisponivel, sqlx::Error> {
        sqlx::query_as::<_, DbHorarioDisponivel>(
            "INSERT INTO horario_disponivel (dia_id, inicio, fim, duracao_minutos, capacidade_por_instrutora)
             VALUES ($1, $2, $3, $4, $5) RETURNING *",
        )
        .bind(h.dia_id)
        .bind(h.inicio)
        .bind(h.fim)
        .bind(h.duracao_minutos)
        .bind(h.capacidade_por_instrutora)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(&self, h: &DbHorarioDisponivel) -> Result<DbHorarioDisponivel, sqlx::Error> {
        sqlx::query_as::<_, DbHorarioDisponivel>(
            "UPDATE horario_disponivel
             SET dia_id=$2, inicio=$3, fim=$4, duracao_minutos=$5, capacidade_por_instrutora=$6
             WHERE id=$1 RETURNING *",
        )
        .bind(h.id)
        .bind(h.dia_id)
        .bind(h.inicio)
        .bind(h.fim)
        .bind(h.duracao_minutos)
        .bind(h.capacidade_por_instrutora)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM horario_disponivel WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
