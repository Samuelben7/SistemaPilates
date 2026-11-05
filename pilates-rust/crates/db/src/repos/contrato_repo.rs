//! ContratoInstrutoraRepo.

use async_trait::async_trait;
use sqlx::PgPool;
use chrono::NaiveDate;
use rust_decimal::Decimal;

use super::{Repository, RepoCtx};
use crate::schema::DbContratoInstrutora;

pub struct ContratoRepo {
    ctx: RepoCtx,
}

impl ContratoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_instrutora(
        &self,
        instrutora_id: i64,
    ) -> Result<Vec<DbContratoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            "SELECT * FROM contrato_instrutora WHERE instrutora_id = $1 ORDER BY data_inicio DESC",
        )
        .bind(instrutora_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Vigente em uma data: ativo + data_inicio <= data + (data_fim null OR data_fim >= data).
    pub async fn find_vigente(
        &self,
        estudio_id: i64,
        instrutora_id: i64,
        data: NaiveDate,
    ) -> Result<Option<DbContratoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            r#"SELECT * FROM contrato_instrutora
               WHERE estudio_id = $1 AND instrutora_id = $2
                 AND ativo = TRUE
                 AND data_inicio <= $3
                 AND (data_fim IS NULL OR data_fim >= $3)
               ORDER BY data_inicio DESC
               LIMIT 1"#,
        )
        .bind(estudio_id)
        .bind(instrutora_id)
        .bind(data)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    pub async fn list_vigentes_by_estudio(
        &self,
        estudio_id: i64,
    ) -> Result<Vec<DbContratoInstrutora>, sqlx::Error> {
        let hoje = chrono::Utc::now().date_naive();
        sqlx::query_as::<_, DbContratoInstrutora>(
            r#"SELECT * FROM contrato_instrutora
               WHERE estudio_id = $1 AND ativo = TRUE
                 AND data_inicio <= $2
                 AND (data_fim IS NULL OR data_fim >= $2)
               ORDER BY data_inicio DESC"#,
        )
        .bind(estudio_id)
        .bind(hoje)
        .fetch_all(&self.ctx.pool)
        .await
    }
}

#[async_trait]
impl Repository<DbContratoInstrutora, i64> for ContratoRepo {
    async fn find(&self, id: i64) -> Result<Option<DbContratoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            "SELECT * FROM contrato_instrutora WHERE id=$1",
        )
        .bind(id)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    async fn list(&self) -> Result<Vec<DbContratoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            "SELECT * FROM contrato_instrutora LIMIT 1000",
        )
        .fetch_all(&self.ctx.pool)
        .await
    }

    async fn create(
        &self,
        c: &DbContratoInstrutora,
    ) -> Result<DbContratoInstrutora, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            r#"INSERT INTO contrato_instrutora
                 (estudio_id, instrutora_id, percentual_pagamento, percentual_totalpass,
                  data_inicio, data_fim, ativo, observacoes, criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *"#,
        )
        .bind(c.estudio_id)
        .bind(c.instrutora_id)
        .bind(c.percentual_pagamento)
        .bind(c.percentual_totalpass)
        .bind(c.data_inicio)
        .bind(c.data_fim)
        .bind(c.ativo)
        .bind(&c.observacoes)
        .bind(c.criado_em)
        .bind(c.atualizado_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(
        &self,
        c: &DbContratoInstrutora,
    ) -> Result<DbContratoInstrutora, sqlx::Error> {
        sqlx::query_as::<_, DbContratoInstrutora>(
            r#"UPDATE contrato_instrutora
               SET percentual_pagamento=$2, percentual_totalpass=$3,
                   data_inicio=$4, data_fim=$5, ativo=$6, observacoes=$7,
                   atualizado_em=NOW()
               WHERE id=$1 RETURNING *"#,
        )
        .bind(c.id)
        .bind(c.percentual_pagamento)
        .bind(c.percentual_totalpass)
        .bind(c.data_inicio)
        .bind(c.data_fim)
        .bind(c.ativo)
        .bind(&c.observacoes)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM contrato_instrutora WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
