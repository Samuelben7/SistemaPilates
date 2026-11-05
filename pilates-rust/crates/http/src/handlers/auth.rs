//! Auth handlers.

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use db::repos::Repository as _;
use pilates_core::domain::status::TipoUsuario;
use serde_json::json;
use services::auth_service::{AuthService, LoginRequest, RefreshRequest, RegisterRequest, TokenPair};

use crate::{extractors::AuthUser, state::AppState};

pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let svc = AuthService::new(state.pool.clone(), state.cache.clone(), state.jwt.clone());
    let user = match svc.login(&req.email, &req.password).await {
        Ok(r) => r,
        Err(e) => {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({"error": e.to_string()})),
            ));
        }
    };

    let repo = db::repos::usuario_repo::UsuarioRepo::new(state.pool.inner.clone());
    let db_user = repo.find(user.user_id).await.ok().flatten();

    // Denormaliza o user completo para `{access, refresh, user: {...}, estudio, estudios}`
    // — idêntico ao que SimpleJWT + LoginSerializer do Django retornava.
    let user_obj = if let Some(ref u) = db_user {
        json!({
            "user_id": user.user_id,
            "id": user.user_id,
            "email": user.email,
            "first_name": u.first_name,
            "last_name": u.last_name,
            "tipo": u.tipo,
            "cpf_cnpj": u.cpf_cnpj,
            "data_nascimento": u.data_nascimento.map(|d| d.to_string()),
            "cep": u.cep,
            "estado": u.estado,
            "bairro": u.bairro,
            "numero": u.numero,
            "complemento": u.complemento,
            "foto_perfil": u.foto_perfil,
            "foto_perfil_url": u.foto_perfil,
            "estudio": u.estudio_id,
            "must_change_password": u.must_change_password,
        })
    } else {
        json!({
            "user_id": user.user_id,
            "id": user.user_id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "tipo": user.tipo,
            "must_change_password": false,
        })
    };

    // Carrega estúdio (se for owner ou tem estudio_id)
    let estudio_obj = if let Some(ref u) = db_user {
        if let Some(estudio_id) = u.estudio_id {
            let row: Option<(String, Option<String>, Option<String>)> = sqlx::query_as(
                "SELECT nome, logo, cnpj FROM estudio WHERE id = $1",
            )
            .bind(estudio_id)
            .fetch_optional(&state.pool.inner)
            .await
            .ok()
            .flatten();
            row.map(|(nome, logo, cnpj)| {
                json!({
                    "id": estudio_id,
                    "nome": nome,
                    "logo_url": logo,
                    "endereco": null,
                    "cnpj": cnpj,
                })
            })
        } else {
            None
        }
    } else {
        None
    };

    // Se for instrutora, carrega lista de estúdios vinculados
    let estudios_obj = if let Some(ref u) = db_user {
        if u.tipo == "instrutora" {
            let estudios: Vec<(i64, String)> = sqlx::query_as(
                r#"SELECT e.id, e.nome FROM estudio e
                   JOIN estudio_instrutora ei ON ei.estudio_id = e.id
                   WHERE ei.instrutora_id = $1"#,
            )
            .bind(user.user_id)
            .fetch_all(&state.pool.inner)
            .await
            .unwrap_or_default();
            Some(
                estudios
                    .into_iter()
                    .map(|(id, nome)| json!({"id": id, "nome": nome}))
                    .collect::<Vec<_>>(),
            )
        } else {
            None
        }
    } else {
        None
    };

    // Se for estúdio, busca o estúdio dono
    let estudio_owner = sqlx::query_as::<_, (i64, String, Option<String>, Option<String>)>(
        "SELECT id, nome, logo, cnpj FROM estudio WHERE owner_id = $1 LIMIT 1",
    )
    .bind(user.user_id)
    .fetch_optional(&state.pool.inner)
    .await
    .ok()
    .flatten();

    let mut body = json!({
        "access": user.access,
        "refresh": user.refresh,
        "user": user_obj,
    });

    if let Some((eid, enome, elogo, ecnpj)) = estudio_owner {
        body["estudio"] = json!({
            "id": eid,
            "nome": enome,
            "logo_url": elogo,
            "endereco": null,
            "cnpj": ecnpj,
        });
    } else if let Some(est) = estudio_obj {
        body["estudio"] = est;
    }

    if let Some(ests) = estudios_obj {
        body["estudios"] = json!(ests);
    }

    // Permissão de matrícula (instrutora): true se a dona liberou em ALGUM estúdio vinculado.
    if let Some(ref u) = db_user {
        if u.tipo == "instrutora" {
            let pode: bool = sqlx::query_scalar(
                "SELECT COALESCE(bool_or(pode_matricular), false) FROM estudio_instrutora WHERE instrutora_id = $1",
            )
            .bind(user.user_id)
            .fetch_one(&state.pool.inner)
            .await
            .unwrap_or(false);
            body["user"]["pode_matricular"] = json!(pode);
        }
    }

    Ok(Json(body))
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
        Ok(r) => {
            // Envia email de confirmação (fire-and-forget).
            let email = state.email.clone();
            let to = r.email.clone();
            let link = format!(
                "{}/api/confirm-email/{}/{}/",
                email.base_url(),
                r.user_id,
                r.activation_token
            );
            tokio::spawn(async move {
                if let Err(e) = email.send_confirmation(&to, &link).await {
                    tracing::error!("Falha ao enviar email de confirmação: {e}");
                }
            });
            Ok(Json(json!({
                "user_id": r.user_id,
                "email": r.email,
                "message": "Usuário criado. Verifique seu email para ativar."
            })))
        }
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

/// GET /api/confirm-email/{uid}/{token}
/// Versão simplificada: ignora uid, usa token.
/// Versão completa: /api/confirm-email/{uid}/{token}/ — também aceitamos o token puro.
pub async fn confirm_email(
    State(state): State<AppState>,
    Path((_uid, token)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let user_id =
        match services::usuario_service::UsuarioService::activate_by_token(&state.pool, &token)
            .await
        {
            Ok(id) => id,
            Err(e) => {
                return Err((
                    StatusCode::BAD_REQUEST,
                    Json(json!({"error": e.to_string()})),
                ));
            }
        };
    Ok(Json(json!({
        "user_id": user_id,
        "status": "ok",
        "message": "Conta ativada. Faça login para redefinir sua senha.",
    })))
}

/// POST /api/auth/change-password
pub async fn change_password(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Json(req): Json<ChangePasswordBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let repo = db::repos::usuario_repo::UsuarioRepo::new(state.pool.inner.clone());
    let user = match repo.find(auth_user.user_id).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return Err((
                StatusCode::NOT_FOUND,
                Json(json!({"error": "Usuário não encontrado"})),
            ));
        }
        Err(e) => {
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": e.to_string()})),
            ));
        }
    };
    match auth::verify(&user.password, &req.old_password) {
        Ok(true) => {}
        Ok(false) => {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(json!({"error": "Senha atual incorreta"})),
            ));
        }
        Err(e) => {
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"error": e.to_string()})),
            ));
        }
    }
    if let Err(e) = services::usuario_service::UsuarioService::set_password(
        &state.pool,
        auth_user.user_id,
        &req.new_password,
    )
    .await
    {
        return Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": e.to_string()})),
        ));
    }
    Ok(Json(json!({"status": "ok", "message": "Senha atualizada"})))
}

#[derive(Debug, serde::Deserialize)]
pub struct ForgotPasswordBody {
    pub email: String,
}

/// POST /api/auth/forgot-password
/// Sempre responde igual para não revelar se o email existe.
pub async fn forgot_password(
    State(state): State<AppState>,
    Json(req): Json<ForgotPasswordBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let email = req.email.trim().to_lowercase();
    if email.is_empty() || !email.contains('@') {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "Email inválido"})),
        ));
    }

    let user: Option<(i64, String)> = sqlx::query_as(
        "SELECT id, first_name FROM usuario WHERE email = $1 AND is_active = TRUE",
    )
    .bind(&email)
    .fetch_optional(&state.pool.inner)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))))?;

    if let Some((_uid, first_name)) = user {
        let code = uuid::Uuid::new_v4().simple().to_string()[..6].to_uppercase();
        let expires = chrono::Utc::now() + chrono::Duration::hours(1);
        sqlx::query(
            "UPDATE usuario SET password_reset_token = $1, password_reset_expires = $2
             WHERE email = $3",
        )
        .bind(&code)
        .bind(expires)
        .bind(&email)
        .execute(&state.pool.inner)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))))?;

        let email_svc = state.email.clone();
        let to = email.clone();
        tokio::spawn(async move {
            if let Err(e) = email_svc.send_password_reset(&to, &first_name, &code).await {
                tracing::error!("Falha ao enviar reset de senha: {e}");
            }
        });
    }

    Ok(Json(json!({
        "ok": true,
        "message": "Se o email existir, enviamos um código de redefinição."
    })))
}

#[derive(Debug, serde::Deserialize)]
pub struct ResetPasswordBody {
    pub email: String,
    pub code: String,
    pub new_password: String,
}

/// POST /api/auth/reset-password
pub async fn reset_password(
    State(state): State<AppState>,
    Json(req): Json<ResetPasswordBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    if req.new_password.len() < 6 {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "A nova senha deve ter no mínimo 6 caracteres"})),
        ));
    }
    let email = req.email.trim().to_lowercase();
    let row: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM usuario
         WHERE email = $1 AND password_reset_token = $2
           AND password_reset_expires > NOW() AND is_active = TRUE",
    )
    .bind(&email)
    .bind(req.code.trim().to_uppercase())
    .fetch_optional(&state.pool.inner)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))))?;
    let Some(uid) = row else {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "Código inválido ou expirado"})),
        ));
    };
    services::usuario_service::UsuarioService::set_password(&state.pool, uid, &req.new_password)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))))?;
    sqlx::query(
        "UPDATE usuario SET password_reset_token = NULL, password_reset_expires = NULL,
                            must_change_password = FALSE WHERE id = $1",
    )
    .bind(uid)
    .execute(&state.pool.inner)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))))?;
    Ok(Json(json!({"ok": true, "message": "Senha redefinida com sucesso"})))
}

#[derive(Debug, serde::Deserialize)]
pub struct ChangePasswordBody {
    /// Mantido temporariamente por compatibilidade com clientes antigos.
    /// A identidade autorizada vem exclusivamente do JWT.
    #[serde(default)]
    pub user_id: i64,
    pub old_password: String,
    pub new_password: String,
}
