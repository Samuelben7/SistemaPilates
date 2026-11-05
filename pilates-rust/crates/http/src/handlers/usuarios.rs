//! Handler de Usuários — update de perfil (PATCH /usuarios/{id}).

use axum::{
    extract::{Multipart, Path, State},
    http::HeaderMap,
    Json,
};
use serde::Deserialize;

use crate::{dto::usuario_to_dto, errors::ApiResult, extractors::AuthUser, state::AppState};

#[derive(Debug, Deserialize)]
pub struct UsuarioPatch {
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub email: Option<String>,
    pub cpf_cnpj: Option<String>,
    pub data_nascimento: Option<chrono::NaiveDate>,
    pub cep: Option<String>,
    pub estado: Option<String>,
    pub bairro: Option<String>,
    pub numero: Option<String>,
    pub complemento: Option<String>,
    pub foto_perfil: Option<String>,
    /// Somente a dona pode definir a senha de um aluno.
    pub password: Option<String>,
}

/// PATCH /usuarios/{id} — atualização parcial do perfil (COALESCE mantém o que não vier).
pub async fn patch(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<UsuarioPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    let alvo: Option<(String, Option<i64>)> =
        sqlx::query_as("SELECT tipo, estudio_id FROM usuario WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool.inner)
            .await?;
    let (alvo_tipo, alvo_estudio) = alvo.ok_or_else(|| {
        crate::errors::ApiError::NotFound(format!("Usuário {} não encontrado", id))
    })?;

    if user.user_id != id {
        if !user.is_owner() {
            return Err(crate::errors::ApiError::Forbidden(
                "Somente a dona do estúdio pode alterar dados de alunos.".into(),
            ));
        }
        let eid = alvo_estudio.ok_or_else(|| {
            crate::errors::ApiError::Forbidden("Aluno sem estúdio vinculado.".into())
        })?;
        user.require_owns_estudio(&state.pool.inner, eid).await?;
    }

    if body.password.is_some() && (alvo_tipo != "aluno" || !user.is_owner()) {
        return Err(crate::errors::ApiError::Forbidden(
            "A senha do aluno só pode ser redefinida pela dona.".into(),
        ));
    }

    let updated: db::schema::DbUsuario = sqlx::query_as(
        r#"UPDATE usuario SET
             first_name       = COALESCE($2, first_name),
             last_name        = COALESCE($3, last_name),
             email            = COALESCE($4, email),
             cpf_cnpj         = COALESCE($5, cpf_cnpj),
             data_nascimento  = COALESCE($6, data_nascimento),
             cep              = COALESCE($7, cep),
             estado           = COALESCE($8, estado),
             bairro           = COALESCE($9, bairro),
             numero           = COALESCE($10, numero),
             complemento      = COALESCE($11, complemento),
             foto_perfil      = COALESCE($12, foto_perfil)
           WHERE id = $1
           RETURNING *"#,
    )
    .bind(id)
    .bind(body.first_name)
    .bind(body.last_name)
    .bind(body.email)
    .bind(body.cpf_cnpj)
    .bind(body.data_nascimento)
    .bind(body.cep)
    .bind(body.estado)
    .bind(body.bairro)
    .bind(body.numero)
    .bind(body.complemento)
    .bind(body.foto_perfil)
    .fetch_optional(&state.pool.inner)
    .await?
    .ok_or(crate::errors::ApiError::NotFound(format!(
        "Usuário {} não encontrado",
        id
    )))?;

    if let Some(senha) = body.password {
        if senha.trim().len() < 6 {
            return Err(crate::errors::ApiError::BadRequest(
                "A senha deve ter ao menos 6 caracteres.".into(),
            ));
        }
        services::usuario_service::UsuarioService::set_password(&state.pool, id, &senha)
            .await
            .map_err(|e| crate::errors::ApiError::Internal(e.to_string()))?;
        sqlx::query("UPDATE usuario SET must_change_password = FALSE WHERE id = $1")
            .bind(id)
            .execute(&state.pool.inner)
            .await?;
    }

    Ok(Json(usuario_to_dto(&updated)))
}

/// POST /usuarios/{id}/foto — upload de foto de perfil (multipart).
/// RBAC: o próprio usuário ou a dona. Salva em MEDIA_ROOT e grava `/media/...`.
pub async fn upload_foto(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> ApiResult<Json<serde_json::Value>> {
    if !(user.is_owner() || user.user_id == id) {
        return Err(crate::errors::ApiError::Forbidden(
            "Você só pode alterar a sua própria foto".into(),
        ));
    }

    // Extrai o primeiro campo que seja um arquivo de imagem.
    let mut ext = String::from("jpg");
    let mut dados: Option<Vec<u8>> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| crate::errors::ApiError::BadRequest(format!("multipart inválido: {e}")))?
    {
        let file_name = field.file_name().map(|s| s.to_string());
        let content_type = field.content_type().map(|s| s.to_string());
        let is_image = file_name.is_some()
            || content_type
                .as_deref()
                .map(|c| c.starts_with("image/"))
                .unwrap_or(false);
        if !is_image {
            continue;
        }
        if let Some(fname) = &file_name {
            if let Some(e) = fname.rsplit('.').next() {
                if !e.is_empty() && e.len() <= 5 {
                    ext = e.to_lowercase();
                }
            }
        } else if let Some(ct) = &content_type {
            ext = match ct.as_str() {
                "image/png" => "png".into(),
                "image/webp" => "webp".into(),
                _ => "jpg".into(),
            };
        }
        let bytes = field
            .bytes()
            .await
            .map_err(|e| crate::errors::ApiError::BadRequest(format!("falha ao ler arquivo: {e}")))?;
        dados = Some(bytes.to_vec());
        break;
    }
    let dados = dados.ok_or_else(|| {
        crate::errors::ApiError::BadRequest("nenhum arquivo de imagem enviado".into())
    })?;

    // Salva no filesystem (MEDIA_ROOT/perfil/xxxx.ext).
    let media_root = std::env::var("MEDIA_ROOT").unwrap_or_else(|_| "./media".to_string());
    let rel = services::files::FilesService::generate_path("perfil", &ext); // perfil/xxxx.ext
    let abs = services::files::FilesService::resolve_abs(&media_root, &rel);
    if let Some(parent) = abs.parent() {
        tokio::fs::create_dir_all(parent).await.ok();
    }
    tokio::fs::write(&abs, &dados)
        .await
        .map_err(|e| crate::errors::ApiError::Internal(format!("falha ao salvar imagem: {e}")))?;

    let path_url = format!("/media/{}", rel);
    sqlx::query("UPDATE usuario SET foto_perfil = $1 WHERE id = $2")
        .bind(&path_url)
        .bind(id)
        .execute(&state.pool.inner)
        .await?;

    // URL absoluta a partir do Host da requisição (adapta ao IP/host do cliente).
    let host = headers.get("host").and_then(|h| h.to_str().ok()).unwrap_or("");
    let foto_url = if host.is_empty() {
        path_url.clone()
    } else {
        format!("http://{}{}", host, path_url)
    };

    Ok(Json(serde_json::json!({
        "foto_perfil": path_url,
        "foto_perfil_url": foto_url,
    })))
}
