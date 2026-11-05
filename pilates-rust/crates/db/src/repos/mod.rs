//! Repos — trait genérico + implementações para cada entidade.
//!
//! Implementação concreta de cada CRUD virá na Fase 3.

use async_trait::async_trait;
use sqlx::PgPool;

pub mod usuario_repo;
pub mod estudio_repo;
pub mod dia_repo;
pub mod horario_repo;
pub mod atribuicao_repo;
pub mod matricula_repo;
pub mod plano_repo;
pub mod contrato_repo;
pub mod matricula_plano_repo;
pub mod aula_repo;
pub mod pagamento_repo;
pub mod evolucao_repo;

pub use usuario_repo::*;
pub use estudio_repo::*;
pub use dia_repo::*;
pub use horario_repo::*;
pub use atribuicao_repo::*;
pub use matricula_repo::*;
pub use plano_repo::*;
pub use contrato_repo::*;
pub use matricula_plano_repo::*;
pub use aula_repo::*;
pub use pagamento_repo::*;
pub use evolucao_repo::*;

/// Trait genérico para repositórios.
#[async_trait]
pub trait Repository<T, Id> {
    async fn find(&self, id: Id) -> Result<Option<T>, sqlx::Error>;
    async fn list(&self) -> Result<Vec<T>, sqlx::Error>;
    async fn create(&self, entity: &T) -> Result<T, sqlx::Error>;
    async fn update(&self, entity: &T) -> Result<T, sqlx::Error>;
    async fn delete(&self, id: Id) -> Result<(), sqlx::Error>;
}

/// Helper compartilhado para repos: hold de PgPool.
pub struct RepoCtx {
    pub pool: PgPool,
}

impl RepoCtx {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}
