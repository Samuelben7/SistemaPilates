//! Erros de domínio — agnósticos de I/O.

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, Serialize, Deserialize, Clone)]
pub enum DomainError {
    #[error("Validação: {0}")]
    Validation(String),

    #[error("Não encontrado: {0}")]
    NotFound(String),

    #[error("Conflito: {0}")]
    Conflict(String),

    #[error("Proibido: {0}")]
    Forbidden(String),

    #[error("Não autorizado")]
    Unauthorized,

    #[error("Erro interno: {0}")]
    Internal(String),
}

pub type DomainResult<T> = Result<T, DomainError>;
