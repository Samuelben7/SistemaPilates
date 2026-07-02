//! AulaMinistradaRepo.

use async_trait::async_trait;
use sqlx::PgPool;
use chrono::NaiveDate;

use super::{Repository, RepoCtx};
use crate::schema::DbAulaMinistrada;

pub struct AulaRepo {
    ctx: RepoCtx,
}

impl AulaRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_instrutora_periodo(
        &self,
        instrutora_id: i64,
        mes: i16,
        ano: i32,
    ) -> Result<Vec<DbAulaMinistrada>, sqlx::Error> {
        let (inicio, fim) = mes_para_range(mes, ano);
        sqlx::query_as::<_, DbAulaMinistrada>(
            r#"SELECT * FROM aula_ministrada
               WHERE instrutora_id = $1
                 AND data_aula BETWEEN $2 AND $3
               ORDER BY data_aula DESC, horario_inicio DESC"#,
        )
        .bind(instrutora_id)
        .bind(inicio)
        .bind(fim)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn list_by_instrutora_mes(
        &self,
        instrutora_id: i64,
        mes: i16,
        ano: i32,
    ) -> Result<Vec<DbAulaMinistrada>, sqlx::Error> {
        self.list_by_instrutora_periodo(instrutora_id, mes, ano).await
    }

    /// Para o dashboard financeiro: totaliza por status e soma `valor_instrutora`.
    pub async fn resumo_instrutora_mes(
        &self,
        instrutora_id: i64,
        mes: i16,
        ano: i32,
    ) -> Result<AulaResumo, sqlx::Error> {
        let row: (i64, rust_decimal::Decimal, i64, i64) = sqlx::query_as(
            r#"SELECT
                 COUNT(*) FILTER (WHERE status='finalizada'),
                 COALESCE(SUM(valor_instrutora) FILTER (WHERE status='finalizada'), 0),
                 COUNT(*) FILTER (WHERE status='nao_compareceu'),
                 COUNT(*) FILTER (WHERE status='aguardando')
               FROM aula_ministrada
               WHERE instrutora_id = $1
                 AND EXTRACT(MONTH FROM data_aula) = $2
                 AND EXTRACT(YEAR FROM data_aula) = $3"#,
        )
        .bind(instrutora_id)
        .bind(mes)
        .bind(ano)
        .fetch_one(&self.ctx.pool)
        .await?;
        Ok(AulaResumo {
            finalizadas: row.0,
            valor_total: row.1,
            nao_compareceu: row.2,
            aguardando: row.3,
        })
    }

    /// Aula existe por (matricula_plano, data_aula, horario_inicio)?
    pub async fn find_by_slot(
        &self,
        matricula_plano_id: i64,
        data_aula: NaiveDate,
        horario_inicio: chrono::NaiveTime,
    ) -> Result<Option<DbAulaMinistrada>, sqlx::Error> {
        sqlx::query_as::<_, DbAulaMinistrada>(
            r#"SELECT * FROM aula_ministrada
               WHERE matricula_plano_id = $1
                 AND data_aula = $2
                 AND horario_inicio = $3"#,
        )
        .bind(matricula_plano_id)
        .bind(data_aula)
        .bind(horario_inicio)
        .fetch_optional(&self.ctx.pool)
        .await
    }
}

fn mes_para_range(mes: i16, ano: i32) -> (NaiveDate, NaiveDate) {
    let inicio = NaiveDate::from_ymd_opt(ano, mes as u32, 1).unwrap();
    let fim = if mes == 12 {
        NaiveDate::from_ymd_opt(ano + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(ano, mes as u32 + 1, 1).unwrap()
    };
    (inicio, fim.pred_opt().unwrap_or(inicio))
}

#[derive(Debug, Clone)]
pub struct AulaResumo {
    pub finalizadas: i64,
    pub valor_total: rust_decimal::Decimal,
    pub nao_compareceu: i64,
    pub aguardando: i64,
}

#[async_trait]
impl Repository<DbAulaMinistrada, i64> for AulaRepo {
    async fn find(&self, id: i64) -> Result<Option<DbAulaMinistrada>, sqlx::Error> {
        sqlx::query_as::<_, DbAulaMinistrada>(
            "SELECT * FROM aula_ministrada WHERE id=$1",
        )
        .bind(id)
        .fetch_optional(&self.ctx.pool)
        .await
    }

    async fn list(&self) -> Result<Vec<DbAulaMinistrada>, sqlx::Error> {
        sqlx::query_as::<_, DbAulaMinistrada>(
            "SELECT * FROM aula_ministrada LIMIT 1000",
        )
        .fetch_all(&self.ctx.pool)
        .await
    }

    async fn create(
        &self,
        a: &DbAulaMinistrada,
    ) -> Result<DbAulaMinistrada, sqlx::Error> {
        sqlx::query_as::<_, DbAulaMinistrada>(
            r#"INSERT INTO aula_ministrada
                 (matricula_plano_id, instrutora_id, atribuicao_id, data_aula,
                  horario_inicio, horario_fim, status, presente, aula_dada,
                  permite_reposicao, valor_aula, valor_instrutora,
                  percentual_aplicado, valor_base_aula_plano, observacoes,
                  criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
               RETURNING *"#,
        )
        .bind(a.matricula_plano_id)
        .bind(a.instrutora_id)
        .bind(a.atribuicao_id)
        .bind(a.data_aula)
        .bind(a.horario_inicio)
        .bind(a.horario_fim)
        .bind(&a.status)
        .bind(a.presente)
        .bind(a.aula_dada)
        .bind(a.permite_reposicao)
        .bind(a.valor_aula)
        .bind(a.valor_instrutora)
        .bind(a.percentual_aplicado)
        .bind(a.valor_base_aula_plano)
        .bind(&a.observacoes)
        .bind(a.criado_em)
        .bind(a.atualizado_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(
        &self,
        a: &DbAulaMinistrada,
    ) -> Result<DbAulaMinistrada, sqlx::Error> {
        sqlx::query_as::<_, DbAulaMinistrada>(
            r#"UPDATE aula_ministrada
               SET status=$2, presente=$3, aula_dada=$4, permite_reposicao=$5,
                   valor_aula=$6, valor_instrutora=$7, percentual_aplicado=$8,
                   valor_base_aula_plano=$9, observacoes=$10, atualizado_em=NOW()
               WHERE id=$1 RETURNING *"#,
        )
        .bind(a.id)
        .bind(&a.status)
        .bind(a.presente)
        .bind(a.aula_dada)
        .bind(a.permite_reposicao)
        .bind(a.valor_aula)
        .bind(a.valor_instrutora)
        .bind(a.percentual_aplicado)
        .bind(a.valor_base_aula_plano)
        .bind(&a.observacoes)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM aula_ministrada WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
