//! PagamentoService — regras de negócio.
//!
//! **BUG CORRIGIDO**: `calcular_total` agora filtra `aula_dada=true` (não `presente=true`).

use anyhow::Result;
use db::{
    repos::{pagamento_repo::PagamentoRepo, Repository},
    DbPool,
};
use pilates_core::domain::status::StatusPagamento;
use rust_decimal::Decimal;

pub struct PagamentoService {
    pub pool: DbPool,
}

impl PagamentoService {
    pub fn new(pool: DbPool) -> Self {
        Self { pool }
    }

    /// Marca como pago.
    pub async fn marcar_pago(
        &self,
        pagamento_id: i64,
        data_pagamento: chrono::NaiveDate,
    ) -> Result<()> {
        sqlx::query(
            "UPDATE pagamento_instrutora
             SET status='pago', data_pagamento=$2, atualizado_em=NOW()
             WHERE id=$1",
        )
        .bind(pagamento_id)
        .bind(data_pagamento)
        .execute(&self.pool.inner)
        .await?;
        Ok(())
    }

    /// Cancela pagamento.
    pub async fn cancelar(&self, pagamento_id: i64) -> Result<()> {
        sqlx::query(
            "UPDATE pagamento_instrutora
             SET status='cancelado', atualizado_em=NOW()
             WHERE id=$1",
        )
        .bind(pagamento_id)
        .execute(&self.pool.inner)
        .await?;
        Ok(())
    }

    /// Gera (ou atualiza) pagamento do mês para todas as instrutoras do estúdio.
    /// **Esta é a regra corrigida**: aula_dada, não presente.
    pub async fn gerar_mes(
        &self,
        estudio_id: i64,
        mes: i16,
        ano: i32,
    ) -> Result<usize> {
        // Para cada instrutora do estúdio, get_or_create + calcular_total
        let instrutoras: Vec<(i64,)> = sqlx::query_as(
            r#"SELECT DISTINCT u.id FROM usuario u
               JOIN estudio_instrutora ei ON ei.instrutora_id = u.id
               WHERE ei.estudio_id = $1"#,
        )
        .bind(estudio_id)
        .fetch_all(&self.pool.inner)
        .await?;

        let mut count = 0;
        for (instrutora_id,) in instrutoras {
            // get_or_create via upsert
            sqlx::query(
                r#"INSERT INTO pagamento_instrutora
                     (instrutora_id, mes, ano, total_aulas, valor_total,
                      status, criado_em, atualizado_em)
                   VALUES ($1, $2, $3, 0, 0, 'pendente', NOW(), NOW())
                   ON CONFLICT (instrutora_id, mes, ano) DO NOTHING"#,
            )
            .bind(instrutora_id)
            .bind(mes)
            .bind(ano)
            .execute(&self.pool.inner)
            .await?;

            // Recalcula total
            let repo = PagamentoRepo::new(self.pool.inner.clone());
            if let Some(pag) = repo.find_by_periodo(instrutora_id, mes, ano).await? {
                repo.calcular_total(pag.id).await?;
                count += 1;
            }
        }
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // Testes de integração ficam para Fase 6 (com DB real)
}
