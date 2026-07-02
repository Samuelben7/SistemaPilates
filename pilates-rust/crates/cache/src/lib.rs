//! Camada de cache (Redis wrapper + invalidação).
//! Implementação completa na Fase 1.

pub mod redis_client;
pub mod keys;
pub mod invalidation;

pub use redis_client::*;
pub use keys::*;
