//! Handlers de Estudios — CRUD.

use axum::{
    extract::{Multipart, Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::Utc;
use db::repos::{estudio_repo::EstudioRepo, Repository};
use serde::Deserialize;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    let repo = EstudioRepo::new(state.pool.inner.clone());
    if user.is_admin() {
        return Ok(Json(serde_json::json!(repo.list().await?)));
    }
    let estudio = match user.estudio_atual(&state.pool.inner).await {
        Some(id) => repo.find(id).await?,
        None => None,
    };
    Ok(Json(serde_json::json!(estudio
        .into_iter()
        .collect::<Vec<_>>())))
}

pub async fn retrieve(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    if !user.is_admin() && user.estudio_atual(&state.pool.inner).await != Some(id) {
        return Err(crate::errors::ApiError::Forbidden(
            "Este estúdio não pertence ao usuário autenticado".into(),
        ));
    }
    let repo = EstudioRepo::new(state.pool.inner.clone());
    let e = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!(
            "Estúdio {} não encontrado",
            id
        )))?;
    Ok(Json(serde_json::json!(e)))
}

#[derive(Debug, Deserialize)]
pub struct EstudioCreate {
    pub nome: String,
    pub endereco: Option<String>,
    pub cnpj: Option<String>,
    pub logo: Option<String>,
    pub owner_id: Option<i64>,
    /// Cor primária (white-label) — default #8b3dff.
    pub cor_primaria: Option<String>,
}

/// Cria estudio. Em produção o `owner_id` vem do usuário autenticado (campo preenchido no RegisterView).
pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<EstudioCreate>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_admin()?;
    let owner_id = body
        .owner_id
        .ok_or_else(|| crate::errors::ApiError::BadRequest("owner_id é obrigatório".into()))?;
    let cor_primaria = body
        .cor_primaria
        .as_deref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s.starts_with('#') && s.len() == 7)
        .unwrap_or_else(|| "#8b3dff".to_string());
    let e = db::schema::DbEstudio {
        id: 0,
        nome: body.nome,
        endereco: body.endereco,
        cnpj: body.cnpj,
        logo: body.logo,
        criado_em: Utc::now(),
        owner_id,
        ativo: true,
        cor_primaria,
        notif_aluno_faltou: true,
        notif_aluno_marcou_ausencia: true,
        notif_reposicao_agendada: true,
        notif_plano_vencendo: true,
        notif_aula_finalizada: true,
        notif_aniversariantes: true,
        notif_substituicao: true,
        dia_pagamento: 5,
        salas_modo: "livre".to_string(),
        billing_mode: "manual".to_string(),
    };
    let repo = EstudioRepo::new(state.pool.inner.clone());
    let created = repo.create(&e).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!(created))))
}

/// PATCH /estudios/{id} — aceita **multipart/form-data**.
/// A tela de configuração do estúdio envia os campos de texto (nome/cnpj/
/// endereco) junto com o arquivo `logo` num FormData só. Campos ausentes
/// mantêm o valor atual; se vier arquivo de logo, ele é salvo em MEDIA_ROOT
/// e a coluna `logo` passa a apontar pra `/media/estudio/xxx.ext`.
pub async fn patch(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> ApiResult<Json<serde_json::Value>> {
    // Tenancy: só a dona edita o PRÓPRIO estúdio.
    user.require_owns_estudio(&state.pool.inner, id).await?;

    let mut nome: Option<String> = None;
    let mut endereco: Option<String> = None;
    let mut cnpj: Option<String> = None;
    let mut logo_rel: Option<String> = None; // caminho relativo salvo (se veio arquivo)

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| crate::errors::ApiError::BadRequest(format!("multipart inválido: {e}")))?
    {
        let name = field.name().map(|s| s.to_string()).unwrap_or_default();
        let file_name = field.file_name().map(|s| s.to_string());
        let content_type = field.content_type().map(|s| s.to_string());
        let is_file = file_name.is_some()
            || content_type
                .as_deref()
                .map(|c| c.starts_with("image/"))
                .unwrap_or(false);

        if name == "logo" && is_file {
            // Descobre a extensão pelo nome do arquivo ou content-type.
            let mut ext = String::from("jpg");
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
            let bytes = field.bytes().await.map_err(|e| {
                crate::errors::ApiError::BadRequest(format!("falha ao ler logo: {e}"))
            })?;
            let media_root = std::env::var("MEDIA_ROOT").unwrap_or_else(|_| "./media".to_string());
            let rel = services::files::FilesService::generate_path("estudio", &ext);
            let abs = services::files::FilesService::resolve_abs(&media_root, &rel);
            if let Some(parent) = abs.parent() {
                tokio::fs::create_dir_all(parent).await.ok();
            }
            tokio::fs::write(&abs, &bytes).await.map_err(|e| {
                crate::errors::ApiError::Internal(format!("falha ao salvar logo: {e}"))
            })?;
            logo_rel = Some(format!("/media/{}", rel));
        } else {
            // Campo de texto.
            let val = field
                .text()
                .await
                .map_err(|e| crate::errors::ApiError::BadRequest(format!("campo inválido: {e}")))?;
            match name.as_str() {
                "nome" => nome = Some(val),
                "endereco" => endereco = Some(val),
                "cnpj" => cnpj = Some(val),
                // `logo` como texto (URL já existente) é aceito, mas o arquivo tem prioridade.
                "logo" if logo_rel.is_none() && !val.is_empty() => logo_rel = Some(val),
                _ => {}
            }
        }
    }

    let repo = EstudioRepo::new(state.pool.inner.clone());
    let atual = repo
        .find(id)
        .await?
        .ok_or(crate::errors::ApiError::NotFound(format!(
            "Estúdio {} não encontrado",
            id
        )))?;
    let novo = db::schema::DbEstudio {
        id: atual.id,
        nome: nome.filter(|s| !s.is_empty()).unwrap_or(atual.nome),
        endereco: endereco.or(atual.endereco),
        cnpj: cnpj.or(atual.cnpj),
        logo: logo_rel.or(atual.logo),
        criado_em: atual.criado_em,
        owner_id: atual.owner_id,
        ativo: atual.ativo,
        cor_primaria: atual.cor_primaria,
        notif_aluno_faltou: atual.notif_aluno_faltou,
        notif_aluno_marcou_ausencia: atual.notif_aluno_marcou_ausencia,
        notif_reposicao_agendada: atual.notif_reposicao_agendada,
        notif_plano_vencendo: atual.notif_plano_vencendo,
        notif_aula_finalizada: atual.notif_aula_finalizada,
        notif_aniversariantes: atual.notif_aniversariantes,
        notif_substituicao: atual.notif_substituicao,
        dia_pagamento: atual.dia_pagamento,
        salas_modo: atual.salas_modo,
        billing_mode: atual.billing_mode,
    };
    let updated = repo.update(&novo).await?;

    // Devolve `logo_url` absoluto (Host da requisição) além do objeto atualizado.
    let host = headers
        .get("host")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    let logo_url = match &novo.logo {
        Some(l) if l.starts_with("/") && !host.is_empty() => format!("http://{}{}", host, l),
        Some(l) => l.clone(),
        None => String::new(),
    };
    let mut body = serde_json::to_value(&updated).unwrap_or(serde_json::json!({}));
    if let Some(obj) = body.as_object_mut() {
        obj.insert("logo_url".into(), serde_json::json!(logo_url));
    }
    Ok(Json(body))
}

pub async fn delete(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    user.require_owns_estudio(&state.pool.inner, id).await?;
    let repo = EstudioRepo::new(state.pool.inner.clone());
    repo.delete(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/estudios/{id}/notif-config/ — preferências de notificação do estúdio.
pub async fn get_notif_config(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owns_estudio(&state.pool.inner, id).await?;
    let cfg = services::notif_config_cache::get(&state.cache, &state.pool.inner, id)
        .await
        .map_err(crate::errors::ApiError::from)?;
    Ok(Json(serde_json::json!({
        "estudio_id": id,
        "aluno_faltou": cfg.aluno_faltou,
        "aluno_marcou_ausencia": cfg.aluno_marcou_ausencia,
        "reposicao_agendada": cfg.reposicao_agendada,
        "plano_vencendo": cfg.plano_vencendo,
        "aula_finalizada": cfg.aula_finalizada,
        "aniversariantes": cfg.aniversariantes,
        "substituicao": cfg.substituicao,
    })))
}

#[derive(Debug, Deserialize)]
pub struct NotifConfigPatch {
    pub aluno_faltou: Option<bool>,
    pub aluno_marcou_ausencia: Option<bool>,
    pub reposicao_agendada: Option<bool>,
    pub plano_vencendo: Option<bool>,
    pub aula_finalizada: Option<bool>,
    pub aniversariantes: Option<bool>,
    pub substituicao: Option<bool>,
}

/// PATCH /api/estudios/{id}/notif-config/ — atualiza um subconjunto dos flags.
/// `require_owns_estudio` + invalida o cache pra toggle vigorar em ≤60s.
pub async fn patch_notif_config(
    State(state): State<AppState>,
    user: crate::extractors::AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<NotifConfigPatch>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owns_estudio(&state.pool.inner, id).await?;
    sqlx::query(
        r#"UPDATE estudio SET
            notif_aluno_faltou          = COALESCE($2, notif_aluno_faltou),
            notif_aluno_marcou_ausencia = COALESCE($3, notif_aluno_marcou_ausencia),
            notif_reposicao_agendada    = COALESCE($4, notif_reposicao_agendada),
            notif_plano_vencendo        = COALESCE($5, notif_plano_vencendo),
            notif_aula_finalizada       = COALESCE($6, notif_aula_finalizada),
            notif_aniversariantes       = COALESCE($7, notif_aniversariantes),
            notif_substituicao          = COALESCE($8, notif_substituicao)
          WHERE id = $1"#,
    )
    .bind(id)
    .bind(body.aluno_faltou)
    .bind(body.aluno_marcou_ausencia)
    .bind(body.reposicao_agendada)
    .bind(body.plano_vencendo)
    .bind(body.aula_finalizada)
    .bind(body.aniversariantes)
    .bind(body.substituicao)
    .execute(&state.pool.inner)
    .await?;
    let _ = services::notif_config_cache::invalidate(&state.cache, id).await;
    // Devolve o estado novo.
    get_notif_config(State(state), user, Path(id)).await
}

/// PATCH /api/estudios/{id} — atualiza a identidade visual (logo + cor_primaria).
/// White-label: o app lê o que está salvo aqui pra pintar a SplashScreen e
/// (futuramente) outras telas. Validação simples: cor_primaria tem que ser
/// "#RRGGBB" (7 chars).
pub async fn patch_identidade(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<i64>,
    Json(body): Json<IdentidadeInput>,
) -> ApiResult<Json<serde_json::Value>> {
    // Só a dona do estudio pode mudar a identidade visual.
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    if eid != id {
        return Err(crate::errors::ApiError::Forbidden(
            "Não pode mudar identidade de outro estudio".into(),
        ));
    }

    let cor = body.cor_primaria.as_deref().map(|s| s.trim());
    let cor_valid = match cor {
        Some(s) if s.len() == 7 && s.starts_with('#') => s.to_string(),
        Some(_) => {
            return Err(crate::errors::ApiError::BadRequest(
                "cor_primaria deve ser #RRGGBB".into(),
            ))
        }
        None => "#8b3dff".to_string(),
    };

    // 1) Atualiza logo (se vier) — usa o helper de upload já existente.
    let logo_rel: Option<String> = if let Some(uri) = body.logo_uri.as_deref() {
        Some(uri.to_string())
    } else {
        None
    };

    if logo_rel.is_some() {
        sqlx::query("UPDATE estudio SET cor_primaria = $1, logo = $2 WHERE id = $3")
            .bind(&cor_valid)
            .bind(logo_rel.as_deref().unwrap())
            .bind(id)
            .execute(&state.pool.inner)
            .await?;
    } else {
        sqlx::query("UPDATE estudio SET cor_primaria = $1 WHERE id = $2")
            .bind(&cor_valid)
            .bind(id)
            .execute(&state.pool.inner)
            .await?;
    }

    let e: db::schema::DbEstudio = sqlx::query_as("SELECT * FROM estudio WHERE id = $1")
        .bind(id)
        .fetch_one(&state.pool.inner)
        .await?;
    Ok(Json(serde_json::json!(e)))
}

#[derive(Debug, Deserialize)]
pub struct IdentidadeInput {
    pub cor_primaria: Option<String>,
    pub logo_uri: Option<String>,
}
