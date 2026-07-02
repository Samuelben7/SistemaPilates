//! Core: tipos de domínio puros, sem I/O.
//! Zero dependências de tokio, axum, sqlx.

pub mod domain;

pub use domain::*;
