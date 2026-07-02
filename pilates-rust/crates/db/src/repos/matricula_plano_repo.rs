//! MatriculaPlanoRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbMatriculaPlano;

pub struct MatriculaPlanoRepo {
    ctx: RepoCtx,
}

impl MatriculaPlanoRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_aluno(
        &self,
        aluno_id: i64,
    ) -> Result<Vec<DbMatriculaPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>(
            "SELECT * FROM matricula_plano WHERE aluno_id = $1 ORDER BY criado_em DESC",
        )
        .bind(aluno_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn list_ativas_by_aluno(
        &self,
        aluno_id: i64,
    ) -> Result<Vec<DbMatriculaPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>(
            r#"SELECT * FROM matricula_plano
               WHERE aluno_id = $1 AND status = 'ativo'
                 AND CURRENT_DATE BETWEEN data_inicio AND data_fim
               ORDER BY criado_em DESC LIMIT 1"#,
        )
        .bind(aluno_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn list_by_estudio(
        &self,
        estudio_id: i64,
    ) -> Result<Vec<DbMatriculaPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>(
            r#"SELECT mp.* FROM matricula_plano mp
               JOIN usuario u ON u.id = mp.aluno_id
               WHERE u.estudio_id = $1
               ORDER BY mp.criado_em DESC"#,
        )
        .bind(estudio_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Decrementa `aulas_restantes` em 1 (atômico) — se <= 0, finaliza.
    /// Replica `AulaMinistrada.save` do Django.
    pub async fn decrementar_aulas(
        &self,
        matricula_plano_id: i64,
    ) -> Result<DbMatriculaPlano, sqlx::Error> {
        let mut tx = self.ctx.pool.begin().await?;
        let mp: DbMatriculaPlano = sqlx::query_as(
            "UPDATE matricula_plano
             SET aulas_restantes = COALESCE(aulas_restantes, 0) - 1
             WHERE id = $1
             RETURNING *",
        )
        .bind(matricula_plano_id)
        .fetch_one(&mut *tx)
        .await?;

        // Se rotativo e zerou, finaliza
        if mp.aulas_restantes == Some(0) {
            sqlx::query(
                "UPDATE matricula_plano SET status='finalizado' WHERE id = $1 AND status='ativo'",
            )
            .bind(matricula_plano_id)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;

        // Re-fetch para retornar com status atualizado
        sqlx::query_as::<_, DbMatriculaPlano>("SELECT * FROM matricula_plano WHERE id=$1")
            .bind(matricula_plano_id)
            .fetch_one(&self.ctx.pool)
            .await
    }
}

#[async_trait]
impl Repository<DbMatriculaPlano, i64> for MatriculaPlanoRepo {
    async fn find(&self, id: i64) -> Result<Option<DbMatriculaPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>("SELECT * FROM matricula_plano WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbMatriculaPlano>, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>("SELECT * FROM matricula_plano LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(
        &self,
        m: &DbMatriculaPlano,
    ) -> Result<DbMatriculaPlano, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>(
            r#"INSERT INTO matricula_plano
                 (aluno_id, plano_id, data_inicio, data_fim, valor_pago,
                  status, aulas_restantes, observacoes, criado_em, atualizado_em)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *"#,
        )
        .bind(m.aluno_id)
        .bind(m.plano_id)
        .bind(m.data_inicio)
        .bind(m.data_fim)
        .bind(m.valor_pago)
        .bind(&m.status)
        .bind(m.aulas_restantes)
        .bind(&m.observacoes)
        .bind(m.criado_em)
        .bind(m.atualizado_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(
        &self,
        m: &DbMatriculaPlano,
    ) -> Result<DbMatriculaPlano, sqlx::Error> {
        sqlx::query_as::<_, DbMatriculaPlano>(
            r#"UPDATE matricula_plano
               SET data_inicio=$2, data_fim=$3, valor_pago=$4, status=$5,
                   aulas_restantes=$6, observacoes=$7, atualizado_em=NOW()
               WHERE id=$1 RETURNING *"#,
        )
        .bind(m.id)
        .bind(m.data_inicio)
        .bind(m.data_fim)
        .bind(m.valor_pago)
        .bind(&m.status)
        .bind(m.aulas_restantes)
        .bind(&m.observacoes)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM matricula_plano WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
