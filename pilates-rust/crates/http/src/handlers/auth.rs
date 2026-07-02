//! Auth handlers (Fase 2).

use axum::{extract::State, http::StatusCode, Json};
use pilates_core::domain::status::TipoUsuario;
use serde_json::json;
use services::auth_service::{
    AuthService, LoginRequest, LoginResponse, RefreshRequest, RegisterRequest, TokenPair,
};

use crate::state::AppState;

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<LoginResponse>, (StatusCode, Json<serde_json::Value>)> {
    let svc = AuthService::new(state.pool.clone(), state.cache.clone(), state.jwt.clone());
    match svc.login(&req.email, &req.password).await {
        Ok(r) => Ok(Json(r)),
        Err(e) => Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"error": e.to_string()})),
        )),
    }
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let tipo = match req.tipo.as_str() {
        "estudio" => TipoUsuario::Estudio,
        "instrutora" => TipoUsuario::Instrutora,
        "aluno" => TipoUsuario::Aluno,
        _ => {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(json!({"error": "tipo deve ser estudio|instrutora|aluno"})),
            ));
        }
    };

    let svc = AuthService::new(state.pool.clone(), state.cache.clone(), state.jwt.clone());
    match svc.register(req.email, req.password, tipo).await {
        Ok(r) => Ok(Json(json!({
            "user_id": r.user_id,
            "email": r.email,
            "message": "Usuário criado. Verifique seu email para ativar."
        }))),
        Err(e) => Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"error": e.to_string()})),
        )),
    }
}

pub async fn refresh(
    State(state): State<AppState>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<TokenPair>, (StatusCode, Json<serde_json::Value>)> {
    let svc = AuthService::new(state.pool.clone(), state.cache.clone(), state.jwt.clone());
    match svc.refresh(&req.refresh).await {
        Ok((access, refresh)) => Ok(Json(TokenPair { access, refresh })),
        Err(e) => Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"error": e.to_string()})),
        )),
    }
}

pub async fn logout(
    State(state): State<AppState>,
    Json(req): Json<RefreshRequest>,
) -> Result<StatusCode, (StatusCode, Json<serde_json::Value>)> {
    let svc = AuthService::new(state.pool.clone(), state.cache.clone(), state.jwt.clone());
    match svc.logout(&req.refresh).await {
        Ok(()) => Ok(StatusCode::NO_CONTENT),
        Err(e) => Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"error": e.to_string()})),
        )),
    }
}
