//! Camada de banco (sqlx pool + repos).
//! Implementação completa na Fase 1.

pub mod pool;
pub mod schema;
pub mod repos;

pub use pool::*;
