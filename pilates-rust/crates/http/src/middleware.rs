//! Middleware HTTP de autenticação fail-closed.

use axum::{
    body::Body,
    extract::{Request, State},
    http::{header::AUTHORIZATION, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

use crate::state::AppState;

/// Exige JWT access válido em toda a API, exceto na allowlist pública mínima.
///
/// Alguns handlers antigos ainda não recebem `AuthUser`. Esta barreira central
/// impede que uma rota nova ou legada fique pública por esquecimento.
pub async fn require_api_auth(
    State(state): State<AppState>,
    request: Request<Body>,
    next: Next,
) -> Response {
    if is_public_request(request.method(), request.uri().path()) {
        return next.run(request).await;
    }

    let raw = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let token = raw
        .strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))
        .unwrap_or("")
        .trim();

    if token.is_empty() {
        return unauthorized("Token de autenticação ausente");
    }
    let valid = state
        .jwt
        .decode(token)
        .map(|claims| claims.is_access())
        .unwrap_or(false);
    if !valid {
        return unauthorized("Token inválido ou expirado");
    }

    next.run(request).await
}

fn is_public_request(method: &Method, path: &str) -> bool {
    if method == Method::OPTIONS {
        return true;
    }
    if matches!(method, &Method::GET | &Method::HEAD) && path.starts_with("/media/") {
        return true;
    }
    if method == Method::GET && (path == "/api/health" || path.starts_with("/api/confirm-email/")) {
        return true;
    }
    if method == Method::POST
        && matches!(
            path.trim_end_matches("/"),
            "/api/login"
                | "/api/register"
                | "/api/refresh"
                | "/api/logout"
                | "/api/admin/subscriptions/webhook"
                | "/api/auth/forgot-password"
                | "/api/auth/reset-password"
        )
    {
        return true;
    }
    // Webhook TotalPass: autenticado pelo token secreto no path, não por JWT
    // (a TotalPass não possui um JWT do usuário do Mova).
    if method == Method::POST && path.starts_with("/api/webhooks/totalpass/") {
        return true;
    }
    false
}

fn unauthorized(message: &str) -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": message }))).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_allowlist_is_minimal() {
        assert!(is_public_request(&Method::GET, "/api/health"));
        assert!(is_public_request(&Method::POST, "/api/login/"));
        assert!(is_public_request(
            &Method::GET,
            "/api/confirm-email/1/token/"
        ));
        assert!(is_public_request(
            &Method::POST,
            "/api/admin/subscriptions/webhook"
        ));
        assert!(is_public_request(
            &Method::POST,
            "/api/webhooks/totalpass/token-secreto"
        ));
        assert!(is_public_request(&Method::GET, "/media/perfil/a.webp"));
    }

    #[test]
    fn sensitive_and_unknown_routes_are_closed() {
        assert!(!is_public_request(&Method::GET, "/api/estudios"));
        assert!(!is_public_request(&Method::POST, "/api/push/register"));
        assert!(!is_public_request(&Method::GET, "/api/test/1"));
        assert!(!is_public_request(&Method::GET, "/api/unknown"));
    }
}
