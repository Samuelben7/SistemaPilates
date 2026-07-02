//! AtribuicaoInstrutoraRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbAtribuicaoInstrutora;

pub struct AtribuicaoRepo {
    ctx: RepoCtx,
}

impl AtribuicaoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_instrutora(
        &self,
        instrutora_id: i64,
    ) -> Result<Vec<DbAtribuicaoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbAtribuicaoInstrutora>(
            "SELECT * FROM atribuicao_instrutora WHERE instrutora_id = $1 ORDER BY criada_em DESC",
        )
        .bind(instrutora_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn list_by_estudio(
        &self,
        estudio_id: i64,
    ) -> Result<Vec<DbAtribuicaoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbAtribuicaoInstrutora>(
            r#"SELECT ai.* FROM atribuicao_instrutora ai
               JOIN usuario u ON u.id = ai.instrutora_id
               WHERE u.estudio_id = $1
               ORDER BY ai.criada_em DESC"#,
        )
        .bind(estudio_id)
        .fetch_all(&self.ctx.pool)
        .await
    }
}

#[async_trait]
impl Repository<DbAtribuicaoInstrutora, i64> for AtribuicaoRepo {
    async fn find(&self, id: i64) -> Result<Option<DbAtribuicaoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbAtribuicaoInstrutora>(
            "SELECT * FROM atribuicao_instrutora WHERE id=$1",
        )
        .bind(id)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    async fn list(&self) -> Result<Vec<DbAtribuicaoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbAtribuicaoInstrutora>(
            "SELECT * FROM atribuicao_instrutora LIMIT 1000",
        )
        .fetch_all(&self.ctx.pool)
        .await
    }

    async fn create(
        &self,
        a: &DbAtribuicaoInstrutora,
    ) -> Result<DbAtribuicaoInstrutora, sqlx::Error> {
        sqlx::query_as::<_, DbAtribuicaoInstrutora>(
            "INSERT INTO atribuicao_instrutora (instrutora_id, horario_id, criada_em)
             VALUES ($1, $2, $3) RETURNING *",
        )
        .bind(a.instrutora_id)
        .bind(a.horario_id)
        .bind(a.criada_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(
        &self,
        _a: &DbAtribuicaoInstrutora,
    ) -> Result<DbAtribuicaoInstrutora, sqlx::Error> {
        // Não há update real — só delete + insert
        Err(sqlx::Error::Protocol("atribuicao não editável".into()))
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM atribuicao_instrutora WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
