//! DiaDisponivelRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbDiaDisponivel;

pub struct DiaRepo {
    ctx: RepoCtx,
}

impl DiaRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_estudio(&self, estudio_id: i64) -> Result<Vec<DbDiaDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>(
            "SELECT * FROM dia_disponivel WHERE estudio_id = $1 ORDER BY dia_semana",
        )
        .bind(estudio_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn find_ativo(
        &self,
        estudio_id: i64,
        dia_semana: i16,
    ) -> Result<Option<DbDiaDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>(
            "SELECT * FROM dia_disponivel WHERE estudio_id=$1 AND dia_semana=$2 AND ativo=TRUE",
        )
        .bind(estudio_id)
        .bind(dia_semana)
        .fetch_optional(&self.ctx.pool)
        .await
    }
}

#[async_trait]
impl Repository<DbDiaDisponivel, i64> for DiaRepo {
    async fn find(&self, id: i64) -> Result<Option<DbDiaDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>("SELECT * FROM dia_disponivel WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbDiaDisponivel>, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>("SELECT * FROM dia_disponivel LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, d: &DbDiaDisponivel) -> Result<DbDiaDisponivel, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>(
            "INSERT INTO dia_disponivel (estudio_id, dia_semana, ativo) VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(d.estudio_id)
        .bind(d.dia_semana)
        .bind(d.ativo)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(&self, d: &DbDiaDisponivel) -> Result<DbDiaDisponivel, sqlx::Error> {
        sqlx::query_as::<_, DbDiaDisponivel>(
            "UPDATE dia_disponivel SET dia_semana=$2, ativo=$3 WHERE id=$1 RETURNING *",
        )
        .bind(d.id)
        .bind(d.dia_semana)
        .bind(d.ativo)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM dia_disponivel WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
