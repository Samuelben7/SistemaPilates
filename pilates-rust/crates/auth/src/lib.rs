//! Camada de auth (jwt + password dual + blacklist).
//! Implementação completa na Fase 2.

pub mod jwt;
pub mod password;
pub mod blacklist;

#[allow(unused_imports)]
pub use jwt::*;
#[allow(unused_imports)]
pub use password::*;
#[allow(unused_imports)]
pub use blacklist::*;
