//! EstudioRepo — CRUD básico.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbEstudio;

pub struct EstudioRepo {
    ctx: RepoCtx,
}

impl EstudioRepo {
    pub fn new(pool: PgPool) -> Self {
        Self {
            ctx: RepoCtx::new(pool),
        }
    }

    pub async fn find_by_owner(&self, owner_id: i64) -> Result<Option<DbEstudio>, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>("SELECT * FROM estudio WHERE owner_id = $1")
            .bind(owner_id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    pub async fn list_by_owner(&self, owner_id: i64) -> Result<Vec<DbEstudio>, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>("SELECT * FROM estudio WHERE owner_id = $1 ORDER BY nome")
            .bind(owner_id)
            .fetch_all(&self.ctx.pool)
            .await
    }
}

#[async_trait]
impl Repository<DbEstudio, i64> for EstudioRepo {
    async fn find(&self, id: i64) -> Result<Option<DbEstudio>, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>("SELECT * FROM estudio WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbEstudio>, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>("SELECT * FROM estudio ORDER BY nome LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, e: &DbEstudio) -> Result<DbEstudio, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>(
            r#"INSERT INTO estudio (nome, endereco, cnpj, logo, criado_em, owner_id)
               VALUES ($1, $2, $3, $4, $5, $6) RETURNING *"#,
        )
        .bind(&e.nome)
        .bind(&e.endereco)
        .bind(&e.cnpj)
        .bind(&e.logo)
        .bind(e.criado_em)
        .bind(e.owner_id)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(&self, e: &DbEstudio) -> Result<DbEstudio, sqlx::Error> {
        sqlx::query_as::<_, DbEstudio>(
            r#"UPDATE estudio SET nome=$2, endereco=$3, cnpj=$4, logo=$5
               WHERE id=$1 RETURNING *"#,
        )
        .bind(e.id)
        .bind(&e.nome)
        .bind(&e.endereco)
        .bind(&e.cnpj)
        .bind(&e.logo)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM estudio WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
