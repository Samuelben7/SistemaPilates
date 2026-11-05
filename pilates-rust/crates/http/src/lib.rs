//! Camada HTTP (axum handlers, extractors, error layer).
//! Implementação completa nas Fases 2-4.

pub mod router;
pub mod state;
pub mod errors;
pub mod response;
pub mod extractors;
pub mod middleware;
pub mod handlers;
pub mod dto;

pub use state::AppState;
