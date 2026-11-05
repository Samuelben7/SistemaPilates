//! Push notifications — registro de device token.

use axum::{extract::State, Json};
use serde::Deserialize;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

#[derive(Debug, Deserialize)]
pub struct PushRegister {
    pub token: String,
    pub platform: Option<String>,
}

/// POST /api/push/register — guarda/atualiza o Expo Push Token do usuário
/// autenticado. O usuário vem do JWT; nunca é aceito do corpo da requisição.
pub async fn register(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<PushRegister>,
) -> ApiResult<Json<serde_json::Value>> {
    sqlx::query(
        r#"INSERT INTO push_token (usuario_id, token, platform)
           VALUES ($1, $2, $3)
           ON CONFLICT (token) DO UPDATE
             SET usuario_id = EXCLUDED.usuario_id,
                 platform = EXCLUDED.platform,
                 atualizado_em = NOW()"#,
    )
    .bind(auth.user_id)
    .bind(&body.token)
    .bind(&body.platform)
    .execute(&state.pool.inner)
    .await?;

    Ok(Json(serde_json::json!({"status": "ok"})))
}
