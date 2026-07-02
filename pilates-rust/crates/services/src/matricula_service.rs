//! MatriculaService — criação de matrícula de horário com check de conflito + capacidade.

use anyhow::{anyhow, Result};
use db::{
    repos::{atribuicao_repo::AtribuicaoRepo, matricula_repo::MatriculaRepo, Repository},
    DbPool,
};

pub struct MatriculaService;

impl MatriculaService {
    /// Cria matrícula (horário) com regras:
    /// 1. Sem conflito de horário para o aluno.
    /// 2. Respeitando capacidade do horário.
    pub async fn create(
        pool: &DbPool,
        aluno_id: i64,
        atribuicao_id: i64,
        matricula_plano_id: Option<i64>,
    ) -> Result<i64> {
        let mat_repo = MatriculaRepo::new(pool.inner.clone());
        let atr_repo = AtribuicaoRepo::new(pool.inner.clone());

        // 1. Conflito?
        if mat_repo
            .tem_conflito_aluno(aluno_id, atribuicao_id, None)
            .await?
        {
            return Err(anyhow!("Aluno já matriculado nesse horário"));
        }

        // 2. Capacidade?
        let atribuicao = atr_repo
            .find(atribuicao_id)
            .await?
            .ok_or_else(|| anyhow!("atribuição não encontrada"))?;
        // Buscar capacidade do horário
        let cap: (i32,) = sqlx::query_as(
            r#"SELECT h.capacidade_por_instrutora
               FROM horario_disponivel h
               WHERE h.id = $1"#,
        )
        .bind(atribuicao.horario_id)
        .fetch_one(&pool.inner)
        .await?;
        let count = mat_repo.count_by_atribuicao(atribuicao_id).await?;
        if count >= cap.0 as i64 {
            return Err(anyhow!("Horário lotado (capacidade {})", cap.0));
        }

        // 3. Criar
        let m = db::schema::DbMatricula {
            id: 0,
            aluno_id,
            atribuicao_id,
            matricula_plano_id,
            criada_em: chrono::Utc::now(),
        };
        let created = mat_repo.create(&m).await?;
        Ok(created.id)
    }
}
