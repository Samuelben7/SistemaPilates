//! EvolucaoRepo — CRUD do prontuário.

use async_trait::async_trait;
use sqlx::PgPool;

use super::RepoCtx;
use crate::schema::DbEvolucao;

pub struct EvolucaoRepo {
    ctx: RepoCtx,
}

impl EvolucaoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self {
            ctx: RepoCtx::new(pool),
        }
    }

    /// Cria nova evolução.
    pub async fn create(&self, e: &DbEvolucao) -> Result<DbEvolucao, sqlx::Error> {
        sqlx::query_as::<_, DbEvolucao>(
            r#"INSERT INTO evolucao
                 (aluno_id, estudio_id, registrado_por_id, data_sessao, criado_em,
                  dor_chegada_tem, dor_chegada_escala, dor_saida_tem, dor_saida_escala,
                  power_house, observacoes, mapa_corporal)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
               RETURNING *"#,
        )
        .bind(e.aluno_id)
        .bind(e.estudio_id)
        .bind(e.registrado_por_id)
        .bind(e.data_sessao)
        .bind(e.criado_em)
        .bind(e.dor_chegada_tem)
        .bind(e.dor_chegada_escala)
        .bind(e.dor_saida_tem)
        .bind(e.dor_saida_escala)
        .bind(&e.power_house)
        .bind(&e.observacoes)
        .bind(&e.mapa_corporal)
        .fetch_one(&self.ctx.pool)
        .await
    }

    /// Histórico do aluno, mais recente primeiro.
    pub async fn list_by_aluno(
        &self,
        aluno_id: i64,
    ) -> Result<Vec<DbEvolucao>, sqlx::Error> {
        sqlx::query_as::<_, DbEvolucao>(
            "SELECT * FROM evolucao WHERE aluno_id = $1 ORDER BY data_sessao DESC, criado_em DESC",
        )
        .bind(aluno_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Lista completa (para dashboards/relatórios).
    pub async fn list_all(&self) -> Result<Vec<DbEvolucao>, sqlx::Error> {
        sqlx::query_as::<_, DbEvolucao>(
            "SELECT * FROM evolucao ORDER BY criado_em DESC LIMIT 1000",
        )
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn find(&self, id: i64) -> Result<Option<DbEvolucao>, sqlx::Error> {
        sqlx::query_as::<_, DbEvolucao>("SELECT * FROM evolucao WHERE id = $1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    pub async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM evolucao WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }

    /// Atualização parcial (PATCH). Campos None são mantidos como estão.
    pub async fn update(
        &self,
        id: i64,
        data_sessao: Option<chrono::NaiveDate>,
        dor_chegada_tem: Option<bool>,
        dor_chegada_escala: Option<Option<i16>>,
        dor_saida_tem: Option<bool>,
        dor_saida_escala: Option<Option<i16>>,
        power_house: Option<Option<String>>,
        observacoes: Option<Option<String>>,
        mapa_corporal: Option<serde_json::Value>,
    ) -> Result<DbEvolucao, sqlx::Error> {
        // COALESCE: NULL no argumento mantém o valor atual da coluna. Para
        // colunas NULLABLE (Option<T>), um nível a mais de COALESCE: se o
        // argumento é NULL (não enviado), mantém; se é Some(None) (enviado
        // explicitamente como null), grava NULL.
        sqlx::query_as::<_, DbEvolucao>(
            r#"UPDATE evolucao SET
                data_sessao       = COALESCE($2, data_sessao),
                dor_chegada_tem   = COALESCE($3, dor_chegada_tem),
                dor_chegada_escala = COALESCE($4, dor_chegada_escala),
                dor_saida_tem     = COALESCE($5, dor_saida_tem),
                dor_saida_escala  = COALESCE($6, dor_saida_escala),
                power_house       = COALESCE($7, power_house),
                observacoes       = COALESCE($8, observacoes),
                mapa_corporal     = COALESCE($9, mapa_corporal)
              WHERE id = $1
              RETURNING *"#,
        )
        .bind(id)
        .bind(data_sessao)
        .bind(dor_chegada_tem)
        .bind(dor_chegada_escala)
        .bind(dor_saida_tem)
        .bind(dor_saida_escala)
        .bind(power_house)
        .bind(observacoes)
        .bind(mapa_corporal)
        .fetch_one(&self.ctx.pool)
        .await
    }
}
