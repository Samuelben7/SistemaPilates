//! PlanoRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbPlano;

pub struct PlanoRepo {
    ctx: RepoCtx,
}

impl PlanoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_estudio(&self, estudio_id: i64) -> Result<Vec<DbPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbPlano>(
            "SELECT * FROM plano WHERE estudio_id = $1 ORDER BY criado_em DESC",
        )
        .bind(estudio_id)
        .fetch_all(&self.ctx.pool)
        .await
    }
}

#[async_trait]
impl Repository<DbPlano, i64> for PlanoRepo {
    async fn find(&self, id: i64) -> Result<Option<DbPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbPlano>("SELECT * FROM plano WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbPlano>("SELECT * FROM plano ORDER BY id LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, p: &DbPlano) -> Result<DbPlano, sqlx::Error> {
        sqlx::query_as::<_, DbPlano>(
            r#"INSERT INTO plano (estudio_id, nome, tipo, periodicidade,
                vezes_por_semana, quantidade_aulas, valor_total, valor_por_aula,
                duracao_aula_minutos, ativo, criado_em, atualizado_em)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *"#,
        )
        .bind(p.estudio_id)
        .bind(&p.nome)
        .bind(&p.tipo)
        .bind(&p.periodicidade)
        .bind(p.vezes_por_semana)
        .bind(p.quantidade_aulas)
        .bind(p.valor_total)
        .bind(p.valor_por_aula)
        .bind(p.duracao_aula_minutos)
        .bind(p.ativo)
        .bind(p.criado_em)
        .bind(p.atualizado_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(&self, p: &DbPlano) -> Result<DbPlano, sqlx::Error> {
        sqlx::query_as::<_, DbPlano>(
            r#"UPDATE plano SET nome=$2, tipo=$3, periodicidade=$4,
                vezes_por_semana=$5, quantidade_aulas=$6, valor_total=$7,
                valor_por_aula=$8, duracao_aula_minutos=$9, ativo=$10,
                atualizado_em=NOW()
             WHERE id=$1 RETURNING *"#,
        )
        .bind(p.id)
        .bind(&p.nome)
        .bind(&p.tipo)
        .bind(&p.periodicidade)
        .bind(p.vezes_por_semana)
        .bind(p.quantidade_aulas)
        .bind(p.valor_total)
        .bind(p.valor_por_aula)
        .bind(p.duracao_aula_minutos)
        .bind(p.ativo)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM plano WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
