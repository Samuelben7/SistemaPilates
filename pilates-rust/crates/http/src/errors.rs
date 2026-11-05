//! ApiError — mapeia erros de domínio → JSON 1:1 com Django REST framework.

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("Bad Request: {0}")]
    BadRequest(String),
    #[error("Unauthorized")]
    Unauthorized,
    #[error("Forbidden: {0}")]
    Forbidden(String),
    #[error("Not Found: {0}")]
    NotFound(String),
    #[error("Conflict: {0}")]
    Conflict(String),
    #[error("Unprocessable Entity: {0}")]
    UnprocessableEntity(String),
    #[error("Internal: {0}")]
    Internal(String),
}

impl ApiError {
    pub fn from<E: std::fmt::Display>(e: E) -> Self {
        ApiError::Internal(e.to_string())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, body) = match &self {
            ApiError::BadRequest(m) => (StatusCode::BAD_REQUEST, json!({"error": m})),
            ApiError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                json!({"error": "Não autenticado"}),
            ),
            ApiError::Forbidden(m) => (StatusCode::FORBIDDEN, json!({"error": m})),
            ApiError::NotFound(m) => (StatusCode::NOT_FOUND, json!({"error": m})),
            ApiError::Conflict(m) => (StatusCode::CONFLICT, json!({"error": m})),
            ApiError::UnprocessableEntity(m) => {
                (StatusCode::UNPROCESSABLE_ENTITY, json!({"error": m}))
            }
            ApiError::Internal(m) => {
                tracing::error!(error = %m, "internal");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({"error": "Erro interno do servidor"}),
                )
            }
        };
        (status, Json(body)).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(e: sqlx::Error) -> Self {
        match e {
            sqlx::Error::RowNotFound => ApiError::NotFound("Recurso não encontrado".into()),
            other => ApiError::Internal(other.to_string()),
        }
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(e: anyhow::Error) -> Self {
        let s = e.to_string();
        if s.contains("não encontrada") || s.contains("não encontrado") || s.contains("not found") {
            ApiError::NotFound(s)
        } else if s.contains("autenticação") || s.contains("Credenciais") || s.contains("401") {
            ApiError::Unauthorized
        } else if s.contains("capacidade") || s.contains("sobrep") || s.contains("lote") {
            ApiError::Conflict(s)
        } else {
            ApiError::Internal(s)
        }
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
