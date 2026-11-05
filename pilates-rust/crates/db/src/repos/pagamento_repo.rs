//! PagamentoInstrutoraRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbPagamentoInstrutora;

pub struct PagamentoRepo {
    ctx: RepoCtx,
}

impl PagamentoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_instrutora(
        &self,
        instrutora_id: i64,
    ) -> Result<Vec<DbPagamentoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            "SELECT * FROM pagamento_instrutora WHERE instrutora_id = $1 ORDER BY ano DESC, mes DESC",
        )
        .bind(instrutora_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn find_by_periodo(
        &self,
        instrutora_id: i64,
        mes: i16,
        ano: i32,
    ) -> Result<Option<DbPagamentoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            "SELECT * FROM pagamento_instrutora
             WHERE instrutora_id = $1 AND mes = $2 AND ano = $3",
        )
        .bind(instrutora_id)
        .bind(mes)
        .bind(ano)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    /// Calcula a folha da instrutora somando:
    /// - aulas regulares (`aula_dada=true`);
    /// - check-ins TotalPass confirmados e vinculados à instrutora.
    ///
    /// O filtro é por `aula_ministrada.instrutora_id` (não pelo aluno!), que
    /// era o erro da versão anterior.
    pub async fn calcular_total(
        &self,
        pagamento_id: i64,
    ) -> Result<DbPagamentoInstrutora, sqlx::Error> {
        let row: (i64, rust_decimal::Decimal, i64, rust_decimal::Decimal) = sqlx::query_as(
            r#"SELECT
                 (SELECT COUNT(*) FROM aula_ministrada a
                    WHERE a.instrutora_id = p.instrutora_id
                      AND a.aula_dada = TRUE
                      AND a.data_aula >= make_date(p.ano, p.mes, 1)
                      AND a.data_aula < (make_date(p.ano, p.mes, 1) + INTERVAL '1 month')::date),
                 (SELECT COALESCE(SUM(a.valor_instrutora), 0) FROM aula_ministrada a
                    WHERE a.instrutora_id = p.instrutora_id
                      AND a.aula_dada = TRUE
                      AND a.data_aula >= make_date(p.ano, p.mes, 1)
                      AND a.data_aula < (make_date(p.ano, p.mes, 1) + INTERVAL '1 month')::date),
                 (SELECT COUNT(*) FROM totalpass_checkin t
                    WHERE t.instrutora_id = p.instrutora_id
                      AND t.status = 'confirmado'
                      AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date >= make_date(p.ano, p.mes, 1)
                      AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date < (make_date(p.ano, p.mes, 1) + INTERVAL '1 month')::date),
                 (SELECT COALESCE(SUM(t.valor_instrutora), 0) FROM totalpass_checkin t
                    WHERE t.instrutora_id = p.instrutora_id
                      AND t.status = 'confirmado'
                      AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date >= make_date(p.ano, p.mes, 1)
                      AND (t.started_at AT TIME ZONE 'America/Sao_Paulo')::date < (make_date(p.ano, p.mes, 1) + INTERVAL '1 month')::date)
               FROM pagamento_instrutora p WHERE p.id = $1"#,
        )
        .bind(pagamento_id)
        .fetch_one(&self.ctx.pool)
        .await?;

        sqlx::query_as::<_, DbPagamentoInstrutora>(
            "UPDATE pagamento_instrutora
             SET total_aulas = $2, valor_total = $3
             WHERE id = $1 RETURNING *",
        )
        .bind(pagamento_id)
        .bind((row.0 + row.2) as i32)
        .bind(row.1 + row.3)
        .fetch_one(&self.ctx.pool)
        .await
    }
}

#[async_trait]
impl Repository<DbPagamentoInstrutora, i64> for PagamentoRepo {
    async fn find(&self, id: i64) -> Result<Option<DbPagamentoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            "SELECT * FROM pagamento_instrutora WHERE id=$1",
        )
        .bind(id)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    async fn list(&self) -> Result<Vec<DbPagamentoInstrutora>, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            "SELECT * FROM pagamento_instrutora LIMIT 1000",
        )
        .fetch_all(&self.ctx.pool)
        .await
    }

    async fn create(
        &self,
        p: &DbPagamentoInstrutora,
    ) -> Result<DbPagamentoInstrutora, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            r#"INSERT INTO pagamento_instrutora
                 (instrutora_id, mes, ano, total_aulas, valor_total,
                  status, data_pagamento, observacoes, criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *"#,
        )
        .bind(p.instrutora_id)
        .bind(p.mes)
        .bind(p.ano)
        .bind(p.total_aulas)
        .bind(p.valor_total)
        .bind(&p.status)
        .bind(p.data_pagamento)
        .bind(&p.observacoes)
        .bind(p.criado_em)
        .bind(p.atualizado_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(
        &self,
        p: &DbPagamentoInstrutora,
    ) -> Result<DbPagamentoInstrutora, sqlx::Error> {
        sqlx::query_as::<_, DbPagamentoInstrutora>(
            r#"UPDATE pagamento_instrutora
               SET total_aulas=$2, valor_total=$3, status=$4,
                   data_pagamento=$5, observacoes=$6, atualizado_em=NOW()
               WHERE id=$1 RETURNING *"#,
        )
        .bind(p.id)
        .bind(p.total_aulas)
        .bind(p.valor_total)
        .bind(&p.status)
        .bind(p.data_pagamento)
        .bind(&p.observacoes)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM pagamento_instrutora WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
