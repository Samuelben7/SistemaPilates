//! MatriculaRepo.

use async_trait::async_trait;
use sqlx::PgPool;

use super::{Repository, RepoCtx};
use crate::schema::DbMatricula;

pub struct MatriculaRepo {
    ctx: RepoCtx,
}

impl MatriculaRepo {
    pub fn new(pool: PgPool) -> Self {
        Self { ctx: RepoCtx::new(pool) }
    }

    pub async fn list_by_aluno(&self, aluno_id: i64) -> Result<Vec<DbMatricula>, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>(
            "SELECT * FROM matricula WHERE aluno_id = $1 ORDER BY criada_em DESC",
        )
        .bind(aluno_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    pub async fn list_by_matricula_plano(
        &self,
        mp_id: i64,
    ) -> Result<Vec<DbMatricula>, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>(
            "SELECT * FROM matricula WHERE matricula_plano_id = $1 ORDER BY criada_em DESC",
        )
        .bind(mp_id)
        .fetch_all(&self.ctx.pool)
        .await
    }

    /// Verifica conflito de horário: aluno já matriculado em outra instrutora no mesmo slot.
    pub async fn tem_conflito_aluno(
        &self,
        aluno_id: i64,
        atribuicao_id: i64,
        exclude_matricula: Option<i64>,
    ) -> Result<bool, sqlx::Error> {
        let row: Option<(i64,)> = if let Some(em) = exclude_matricula {
            sqlx::query_as(
                r#"SELECT m.id FROM matricula m
                   JOIN atribuicao_instrutora a1 ON a1.id = m.atribuicao_id
                   JOIN atribuicao_instrutora a2 ON a2.id = $2
                   WHERE m.aluno_id = $1 AND m.id != $3
                     AND a1.horario_id = a2.horario_id
                   LIMIT 1"#,
            )
            .bind(aluno_id)
            .bind(atribuicao_id)
            .bind(em)
            .fetch_optional(&self.ctx.pool)
            .await?
        } else {
            sqlx::query_as(
                r#"SELECT m.id FROM matricula m
                   JOIN atribuicao_instrutora a1 ON a1.id = m.atribuicao_id
                   JOIN atribuicao_instrutora a2 ON a2.id = $2
                   WHERE m.aluno_id = $1
                     AND a1.horario_id = a2.horario_id
                   LIMIT 1"#,
            )
            .bind(aluno_id)
            .bind(atribuicao_id)
            .fetch_optional(&self.ctx.pool)
            .await?
        };
        Ok(row.is_some())
    }

    /// Conta matrículas em uma atribuicao (para checagem de capacidade).
    pub async fn count_by_atribuicao(
        &self,
        atribuicao_id: i64,
    ) -> Result<i64, sqlx::Error> {
        let (n,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM matricula WHERE atribuicao_id = $1")
                .bind(atribuicao_id)
                .fetch_one(&self.ctx.pool)
                .await?;
        Ok(n)
    }
}

#[async_trait]
impl Repository<DbMatricula, i64> for MatriculaRepo {
    async fn find(&self, id: i64) -> Result<Option<DbMatricula>, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>("SELECT * FROM matricula WHERE id=$1")
            .bind(id)
            .fetch_optional(&self.ctx.pool)
            .await
    }

    async fn list(&self) -> Result<Vec<DbMatricula>, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>("SELECT * FROM matricula LIMIT 1000")
            .fetch_all(&self.ctx.pool)
            .await
    }

    async fn create(&self, m: &DbMatricula) -> Result<DbMatricula, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>(
            "INSERT INTO matricula (aluno_id, atribuicao_id, matricula_plano_id, criada_em)
             VALUES ($1, $2, $3, $4) RETURNING *",
        )
        .bind(m.aluno_id)
        .bind(m.atribuicao_id)
        .bind(m.matricula_plano_id)
        .bind(m.criada_em)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn update(&self, m: &DbMatricula) -> Result<DbMatricula, sqlx::Error> {
        sqlx::query_as::<_, DbMatricula>(
            "UPDATE matricula SET atribuicao_id=$2, matricula_plano_id=$3
             WHERE id=$1 RETURNING *",
        )
        .bind(m.id)
        .bind(m.atribuicao_id)
        .bind(m.matricula_plano_id)
        .fetch_one(&self.ctx.pool)
        .await
    }

    async fn delete(&self, id: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM matricula WHERE id = $1")
            .bind(id)
            .execute(&self.ctx.pool)
            .await?;
        Ok(())
    }
}
