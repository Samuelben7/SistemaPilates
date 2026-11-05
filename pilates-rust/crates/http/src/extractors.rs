//! Extractors — `AuthUser` (identidade autenticada via Bearer/JWT access token).
//!
//! Handlers que precisam saber QUEM está chamando (RBAC) recebem `user: AuthUser`.
//! Se o token estiver ausente/ inválido/ não-access → 401 automático.

use axum::{
    extract::FromRequestParts,
    http::{header::AUTHORIZATION, request::Parts, StatusCode},
    Json,
};
use serde_json::json;

use crate::state::AppState;

/// Usuário autenticado, extraído do access token.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user_id: i64,
    pub tipo: String,
    pub estudio_id: Option<i64>,
    pub email: String,
}

impl AuthUser {
    pub fn is_owner(&self) -> bool {
        self.tipo == "estudio"
    }
    pub fn is_instrutora(&self) -> bool {
        self.tipo == "instrutora"
    }
    pub fn is_aluno(&self) -> bool {
        self.tipo == "aluno"
    }
    /// Admin da plataforma (eu). Vê tudo: estúdios, assinaturas, finanças.
    pub fn is_admin(&self) -> bool {
        self.tipo == "admin"
    }
    /// 403 se não for admin.
    pub fn require_admin(&self) -> Result<(), crate::errors::ApiError> {
        if self.is_admin() {
            Ok(())
        } else {
            Err(crate::errors::ApiError::Forbidden(
                "Apenas o admin da plataforma pode acessar este recurso".into(),
            ))
        }
    }
    /// 403 se não for dona do estúdio.
    pub fn require_owner(&self) -> Result<(), crate::errors::ApiError> {
        if self.is_owner() {
            Ok(())
        } else {
            Err(crate::errors::ApiError::Forbidden(
                "Apenas a dona do estúdio pode acessar este recurso".into(),
            ))
        }
    }

    /// Estúdio "atual" do usuário autenticado (para escopar listas sem depender
    /// do frontend mandar `?estudio_id=`). Dona→seu estúdio; instrutora→vínculo;
    /// aluno→usuario.estudio_id.
    pub async fn estudio_atual(&self, pool: &sqlx::PgPool) -> Option<i64> {
        match self.tipo.as_str() {
            "estudio" => {
                sqlx::query_scalar("SELECT id FROM estudio WHERE owner_id = $1 ORDER BY id LIMIT 1")
                    .bind(self.user_id)
                    .fetch_optional(pool)
                    .await
                    .ok()
                    .flatten()
            }
            "instrutora" => sqlx::query_scalar(
                "SELECT estudio_id FROM estudio_instrutora WHERE instrutora_id = $1 LIMIT 1",
            )
            .bind(self.user_id)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten(),
            _ => {
                let r: Result<Option<Option<i64>>, _> =
                    sqlx::query_scalar("SELECT estudio_id FROM usuario WHERE id = $1")
                        .bind(self.user_id)
                        .fetch_optional(pool)
                        .await;
                r.ok().flatten().flatten()
            }
        }
    }

    /// 403 se a dona autenticada NÃO for dona do `estudio_id` informado.
    /// Impede mexer em recursos de outro estúdio (tenancy nas mutações).
    pub async fn require_owns_estudio(
        &self,
        pool: &sqlx::PgPool,
        estudio_id: i64,
    ) -> Result<(), crate::errors::ApiError> {
        self.require_owner()?;
        let ok: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM estudio WHERE id = $1 AND owner_id = $2)",
        )
        .bind(estudio_id)
        .bind(self.user_id)
        .fetch_one(pool)
        .await
        .unwrap_or(false);
        if ok {
            Ok(())
        } else {
            Err(crate::errors::ApiError::Forbidden(
                "Este recurso não pertence ao seu estúdio".into(),
            ))
        }
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = (StatusCode, Json<serde_json::Value>);

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let raw = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let token = raw
            .strip_prefix("Bearer ")
            .or_else(|| raw.strip_prefix("bearer "))
            .unwrap_or("")
            .trim();
        if token.is_empty() {
            return Err(unauth("Token de autenticação ausente"));
        }
        let claims = state
            .jwt
            .decode(token)
            .map_err(|_| unauth("Token inválido ou expirado"))?;
        if !claims.is_access() {
            return Err(unauth("Token não é de acesso"));
        }
        if let Some(reason) = services::auth_service::tenant_access_error(
            &state.pool.inner,
            claims.sub,
            &claims.tipo,
            claims.estudio,
        )
        .await
        {
            return Err((
                StatusCode::FORBIDDEN,
                Json(json!({ "error": reason })),
            ));
        }
        Ok(AuthUser {
            user_id: claims.sub,
            tipo: claims.tipo,
            estudio_id: claims.estudio,
            email: claims.email,
        })
    }
}

fn unauth(msg: &str) -> (StatusCode, Json<serde_json::Value>) {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": msg })))
}
