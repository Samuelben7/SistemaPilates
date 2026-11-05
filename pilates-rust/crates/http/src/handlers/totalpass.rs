//! Configuração de credenciais TotalPass por estúdio (tenant).
//!
//! A API nunca devolve as chaves em texto puro. O PUT aceita atualização
//! parcial: campo vazio mantém a chave já salva. Isso permite trocar só o
//! ambiente/ativo sem exigir que a empresa redigite os segredos.

use axum::{extract::State, http::StatusCode, Json};
use chrono::Datelike;
use serde::Deserialize;
use serde_json::json;

use crate::{errors::ApiResult, extractors::AuthUser, state::AppState};

#[derive(Debug, Deserialize)]
pub struct TotalPassCredentialBody {
    #[serde(default)]
    pub place_api_key: String,
    #[serde(default)]
    pub partner_api_key: String,
    pub ambiente: Option<String>,
    pub ativo: Option<bool>,
    pub place_code: Option<String>,
    pub booking_enabled: Option<bool>,
    pub auto_confirm_checkin: Option<bool>,
}

#[derive(Debug, Clone)]
struct CredentialMeta {
    ambiente: String,
    ativo: bool,
    place_code: Option<String>,
    webhook_url: Option<String>,
    webhook_registered_at: Option<chrono::DateTime<chrono::Utc>>,
    booking_enabled: bool,
    auto_confirm_checkin: bool,
    atualizado_em: Option<chrono::DateTime<chrono::Utc>>,
    last_sync_at: Option<chrono::DateTime<chrono::Utc>>,
}

fn public_status(meta: &CredentialMeta) -> serde_json::Value {
    serde_json::json!({
        "configured": meta.atualizado_em.is_some(),
        "ambiente": meta.ambiente,
        "ativo": meta.ativo,
        "place_api_key_set": meta.atualizado_em.is_some(),
        "partner_api_key_set": meta.atualizado_em.is_some(),
        "place_code": meta.place_code,
        "webhook_url": meta.webhook_url,
        "webhook_registered_at": meta.webhook_registered_at,
        "booking_enabled": meta.booking_enabled,
        "auto_confirm_checkin": meta.auto_confirm_checkin,
        "atualizado_em": meta.atualizado_em,
        "last_sync_at": meta.last_sync_at,
    })
}

fn public_base_url() -> String {
    std::env::var("BASE_URL").unwrap_or_else(|_| "http://localhost:8000".to_string())
}

fn default_meta() -> CredentialMeta {
    CredentialMeta {
        ambiente: "production".into(),
        ativo: false,
        place_code: None,
        webhook_url: None,
        webhook_registered_at: None,
        booking_enabled: false,
        auto_confirm_checkin: true,
        atualizado_em: None,
        last_sync_at: None,
    }
}

/// GET /api/finance/totalpass-credential/
/// Mostra apenas se as chaves existem e o ambiente — nunca o segredo.
pub async fn get_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;

    let row: Option<(
        String,
        bool,
        Option<String>,
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
        bool,
        bool,
        chrono::DateTime<chrono::Utc>,
        Option<chrono::DateTime<chrono::Utc>>,
    )> = sqlx::query_as(
        r#"SELECT ambiente, ativo, place_code, webhook_url, webhook_registered_at,
                  booking_enabled, auto_confirm_checkin, atualizado_em, last_sync_at
           FROM totalpass_credential WHERE estudio_id = $1"#,
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?;

    Ok(Json(match row {
        Some((
            ambiente,
            ativo,
            place_code,
            webhook_url,
            webhook_registered_at,
            booking_enabled,
            auto_confirm_checkin,
            atualizado_em,
            last_sync_at,
        )) => public_status(&CredentialMeta {
            ambiente,
            ativo,
            place_code,
            webhook_url,
            webhook_registered_at,
            booking_enabled,
            auto_confirm_checkin,
            atualizado_em: Some(atualizado_em),
            last_sync_at,
        }),
        None => public_status(&default_meta()),
    }))
}

/// PUT /api/finance/totalpass-credential/
pub async fn put_credential(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<TotalPassCredentialBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;

    let atual: Option<(String, String, String, String, String, bool)> = sqlx::query_as(
        r#"SELECT place_api_key_criptografada, place_api_key_nonce_b64,
                  partner_api_key_criptografada, partner_api_key_nonce_b64,
                  ambiente, ativo
           FROM totalpass_credential WHERE estudio_id = $1"#,
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?;

    let place = body.place_api_key.trim();
    let partner = body.partner_api_key.trim();

    let (place_cript, place_nonce, partner_cript, partner_nonce) =
        if !place.is_empty() || !partner.is_empty() {
            if place.is_empty() || partner.is_empty() {
                // Atualização parcial só é permitida quando as duas chaves já existem.
                if atual.is_none() {
                    return Err(crate::errors::ApiError::BadRequest(
                        "Informe place_api_key e partner_api_key na primeira configuração.".into(),
                    ));
                }
            }
            let (place_cript, place_nonce) = if place.is_empty() {
                let (p, n, _, _, _, _) = atual.as_ref().unwrap();
                (p.clone(), n.clone())
            } else {
                services::totalpass_credentials::encrypt_totalpass_keys(place, partner)
                    .map(|(p, n, _, _)| (p, n))
                    .map_err(crate::errors::ApiError::from)?
            };
            let (partner_cript, partner_nonce) = if partner.is_empty() {
                let (_, _, p, n, _, _) = atual.as_ref().unwrap();
                (p.clone(), n.clone())
            } else {
                services::totalpass_credentials::encrypt_totalpass_keys(place, partner)
                    .map(|(_, _, p, n)| (p, n))
                    .map_err(crate::errors::ApiError::from)?
            };
            (place_cript, place_nonce, partner_cript, partner_nonce)
        } else {
            let Some((p, pn, q, qn, _, _)) = atual.as_ref() else {
                return Err(crate::errors::ApiError::BadRequest(
                    "Informe place_api_key e partner_api_key.".into(),
                ));
            };
            (p.clone(), pn.clone(), q.clone(), qn.clone())
        };

    let ambiente = body
        .ambiente
        .as_deref()
        .unwrap_or_else(|| atual.as_ref().map(|r| r.4.as_str()).unwrap_or("production"));
    if !["staging", "production"].contains(&ambiente) {
        return Err(crate::errors::ApiError::BadRequest(
            "ambiente deve ser 'staging' ou 'production'".into(),
        ));
    }
    let ativo = body
        .ativo
        .unwrap_or_else(|| atual.as_ref().map(|r| r.5).unwrap_or(true));

    sqlx::query(
        r#"INSERT INTO totalpass_credential
             (estudio_id, ambiente, place_api_key_criptografada, place_api_key_nonce_b64,
              partner_api_key_criptografada, partner_api_key_nonce_b64, ativo,
              cadastrado_por_id, criado_em, atualizado_em)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
           ON CONFLICT (estudio_id)
           DO UPDATE SET ambiente = EXCLUDED.ambiente,
                         place_api_key_criptografada = EXCLUDED.place_api_key_criptografada,
                         place_api_key_nonce_b64 = EXCLUDED.place_api_key_nonce_b64,
                         partner_api_key_criptografada = EXCLUDED.partner_api_key_criptografada,
                         partner_api_key_nonce_b64 = EXCLUDED.partner_api_key_nonce_b64,
                         ativo = EXCLUDED.ativo,
                         cadastrado_por_id = EXCLUDED.cadastrado_por_id,
                         atualizado_em = NOW()"#,
    )
    .bind(eid)
    .bind(ambiente)
    .bind(&place_cript)
    .bind(&place_nonce)
    .bind(&partner_cript)
    .bind(&partner_nonce)
    .bind(ativo)
    .bind(user.user_id)
    .execute(&state.pool.inner)
    .await?;

    // Token secreto do nosso webhook (o mesmo usado na URL). Não é o token
    // de autenticação da TotalPass; é o segredo que valida o POST recebido.
    let existing_token: Option<String> = sqlx::query_scalar(
        "SELECT webhook_token FROM totalpass_credential WHERE estudio_id = $1",
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?
    .flatten();
    let webhook_token = existing_token.unwrap_or_else(|| {
        services::asaas_credentials::generate_key_hex()
    });
    let webhook_url = format!(
        "{}/api/webhooks/totalpass/{}",
        public_base_url().trim_end_matches('/'),
        webhook_token
    );
    let place_code = body
        .place_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    sqlx::query(
        r#"UPDATE totalpass_credential
           SET webhook_token = $2,
               webhook_url = $3,
               place_code = COALESCE($4, place_code),
               booking_enabled = COALESCE($5, booking_enabled),
               auto_confirm_checkin = COALESCE($6, auto_confirm_checkin),
               atualizado_em = NOW()
           WHERE estudio_id = $1"#,
    )
    .bind(eid)
    .bind(&webhook_token)
    .bind(&webhook_url)
    .bind(place_code)
    .bind(body.booking_enabled)
    .bind(body.auto_confirm_checkin)
    .execute(&state.pool.inner)
    .await?;

    let meta: (String, bool, Option<String>, Option<String>, Option<chrono::DateTime<chrono::Utc>>, bool, bool, chrono::DateTime<chrono::Utc>, Option<chrono::DateTime<chrono::Utc>>) =
        sqlx::query_as(
            r#"SELECT ambiente, ativo, place_code, webhook_url, webhook_registered_at,
                      booking_enabled, auto_confirm_checkin, atualizado_em, last_sync_at
               FROM totalpass_credential WHERE estudio_id = $1"#,
        )
        .bind(eid)
        .fetch_one(&state.pool.inner)
        .await?;

    tracing::info!(
        "[TOTALPASS] credenciais atualizadas estudio={} por user={} ambiente={} ativo={} booking={}",
        eid,
        user.user_id,
        ambiente,
        ativo,
        meta.5
    );

    Ok(Json(public_status(&CredentialMeta {
        ambiente: meta.0,
        ativo: meta.1,
        place_code: meta.2,
        webhook_url: meta.3,
        webhook_registered_at: meta.4,
        booking_enabled: meta.5,
        auto_confirm_checkin: meta.6,
        atualizado_em: Some(meta.7),
        last_sync_at: meta.8,
    })))
}

/// DELETE /api/finance/totalpass-credential/
pub async fn delete_credential(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<StatusCode> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    sqlx::query("DELETE FROM totalpass_credential WHERE estudio_id = $1")
        .bind(eid)
        .execute(&state.pool.inner)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct AvailabilityQuery {
    pub dias: Option<i64>,
}

/// GET /api/totalpass/disponibilidade/?dias=30
/// Calcula as vagas reais por atribuição/data, já descontando matriculados,
/// faltas e reservas TotalPass confirmadas.
pub async fn availability(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<AvailabilityQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let dias = q.dias.unwrap_or(30).clamp(1, 60);
    let slots = services::totalpass_availability::proximos_dias(&state.pool.inner, eid, dias)
        .await
        .map_err(crate::errors::ApiError::from)?;
    Ok(Json(serde_json::json!({
        "estudio_id": eid,
        "dias": dias,
        "slots": slots,
    })))
}

// =============================================================================
// WEBHOOK DE CHECK-IN
// =============================================================================

#[derive(Debug, Deserialize)]
pub struct WebhookCheckinPayload {
    #[serde(rename = "type")]
    pub event_type: Option<String>,
    pub check_in: WebhookCheckIn,
    pub place: WebhookPlace,
    pub user: WebhookUser,
}

#[derive(Debug, Deserialize)]
pub struct WebhookCheckIn {
    pub started_at: String,
    pub expires_at: Option<String>,
    #[serde(default)]
    pub plan_code: String,
}

#[derive(Debug, Deserialize)]
pub struct WebhookPlace {
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct WebhookUser {
    #[serde(default)]
    pub code: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub document_number: Option<String>,
}

/// POST /api/webhooks/totalpass/{token}
/// Endpoint público: a TotalPass envia o CHECK_IN_CREATED para cá.
pub async fn checkin_webhook(
    State(state): State<AppState>,
    axum::extract::Path(token): axum::extract::Path<String>,
    Json(payload): Json<WebhookCheckinPayload>,
) -> ApiResult<(StatusCode, Json<serde_json::Value>)> {
    if payload.event_type.as_deref() != Some("CHECK_IN_CREATED") {
        return Err(crate::errors::ApiError::UnprocessableEntity(
            "tipo de evento não suportado".into(),
        ));
    }

    let config: Option<(i64, Option<String>, bool)> = sqlx::query_as(
        "SELECT estudio_id, place_code, auto_confirm_checkin
         FROM totalpass_credential WHERE webhook_token = $1 AND ativo = TRUE",
    )
    .bind(&token)
    .fetch_optional(&state.pool.inner)
    .await?;
    let Some((estudio_id, place_code, auto_confirm)) = config else {
        return Err(crate::errors::ApiError::NotFound(
            "webhook TotalPass não encontrado".into(),
        ));
    };

    if let Some(expected) = place_code.as_deref() {
        if !expected.is_empty() && expected != payload.place.code {
            return Err(crate::errors::ApiError::UnprocessableEntity(
                "place.code não corresponde ao estúdio".into(),
            ));
        }
    }

    let started_at = chrono::DateTime::parse_from_rfc3339(&payload.check_in.started_at)
        .map_err(|_| crate::errors::ApiError::UnprocessableEntity(
            "check_in.started_at inválido".into(),
        ))?
        .with_timezone(&chrono::Utc);
    let expires_at = payload
        .check_in
        .expires_at
        .as_deref()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.with_timezone(&chrono::Utc));
    if let Some(exp) = expires_at {
        if exp < chrono::Utc::now() {
            return Err(crate::errors::ApiError::UnprocessableEntity(
                "check-in expirado".into(),
            ));
        }
    }

    let external_key = format!(
        "{}|{}|{}|{}",
        payload.place.code,
        payload.user.code,
        payload.check_in.plan_code,
        started_at.to_rfc3339()
    );

    let plan: Option<rust_decimal::Decimal> = sqlx::query_scalar(
        "SELECT valor_repasse FROM totalpass_plan
         WHERE estudio_id = $1 AND plan_code = $2 AND ativo = TRUE
         ORDER BY atualizado_em DESC LIMIT 1",
    )
    .bind(estudio_id)
    .bind(&payload.check_in.plan_code)
    .fetch_optional(&state.pool.inner)
    .await?;
    let valor = plan.unwrap_or(rust_decimal::Decimal::ZERO);

    // Se o check-in pertence a uma reserva importada, sabemos a ocorrência,
    // a atribuição e a instrutora. A comissão TotalPass é calculada aqui.
    let data_checkin = started_at.date_naive();
    let linked: Option<(i64, i64, rust_decimal::Decimal)> = if payload.user.code.is_empty() {
        None
    } else {
        sqlx::query_as(
            r#"SELECT b.id, ai.instrutora_id, COALESCE(c.percentual_totalpass, 0)
               FROM totalpass_booking b
               JOIN totalpass_occurrence o ON o.id = b.occurrence_id
               JOIN totalpass_event e ON e.id = o.totalpass_event_id
               JOIN atribuicao_instrutora ai ON ai.id = e.atribuicao_id
               LEFT JOIN LATERAL (
                 SELECT c.percentual_totalpass
                 FROM contrato_instrutora c
                 WHERE c.instrutora_id = ai.instrutora_id
                   AND c.estudio_id = $1
                   AND c.ativo = TRUE
                   AND c.data_inicio <= $3
                   AND (c.data_fim IS NULL OR c.data_fim >= $3)
                 ORDER BY c.data_inicio DESC LIMIT 1
               ) c ON TRUE
               WHERE b.estudio_id = $1 AND b.user_external_code = $2
                 AND o.data = $3 AND b.status IN ('active','confirmed')
               LIMIT 1"#,
        )
        .bind(estudio_id)
        .bind(&payload.user.code)
        .bind(data_checkin)
        .fetch_optional(&state.pool.inner)
        .await?
    };
    let (booking_id, instrutora_id, percentual_instrutora, valor_instrutora) =
        match linked {
            Some((booking_id, instrutora_id, percentual)) => {
                let valor_instrutora =
                    (valor * percentual / rust_decimal::Decimal::from(100)).round_dp(2);
                (Some(booking_id), Some(instrutora_id), percentual, valor_instrutora)
            }
            None => (None, None, rust_decimal::Decimal::ZERO, rust_decimal::Decimal::ZERO),
        };

    let status = if plan.is_none() {
        "plano_nao_mapeado"
    } else if auto_confirm {
        "confirmado"
    } else {
        "validado"
    };

    let inserted: Option<i64> = sqlx::query_scalar(
        r#"INSERT INTO totalpass_checkin
             (estudio_id, external_key, place_code, plan_code, user_external_code,
              user_nome, user_email, user_documento, user_telefone,
              started_at, expires_at, status, valor_repasse, raw_payload,
              booking_id, instrutora_id, percentual_instrutora, valor_instrutora)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                   $15, $16, $17, $18)
           ON CONFLICT (estudio_id, external_key) DO NOTHING
           RETURNING id"#,
    )
    .bind(estudio_id)
    .bind(&external_key)
    .bind(&payload.place.code)
    .bind(&payload.check_in.plan_code)
    .bind(&payload.user.code)
    .bind(&payload.user.name)
    .bind(&payload.user.email)
    .bind(&payload.user.document_number)
    .bind(&payload.user.phone)
    .bind(started_at)
    .bind(expires_at)
    .bind(status)
    .bind(valor)
    .bind(serde_json::to_value(&json!({
        "type": payload.event_type,
        "place": payload.place.name,
        "plan_code": payload.check_in.plan_code,
    })).unwrap_or_default())
    .bind(booking_id)
    .bind(instrutora_id)
    .bind(percentual_instrutora)
    .bind(valor_instrutora)
    .fetch_optional(&state.pool.inner)
    .await?;

    if inserted.is_none() {
        return Ok((
            StatusCode::OK,
            Json(serde_json::json!({
                "ok": true,
                "duplicado": true,
                "mensagem": "Check-in já registrado",
            })),
        ));
    }

    Ok((
        StatusCode::OK,
        Json(serde_json::json!({
            "ok": true,
            "duplicado": false,
            "estudio_id": estudio_id,
            "status": status,
            "valor_repasse": valor,
        })),
    ))
}

fn client_for(
    creds: &services::totalpass_credentials::TotalPassCredentials,
) -> services::totalpass_client::TotalPassClient {
    services::totalpass_client::TotalPassClient::new(
        creds.place_api_key.clone(),
        creds.partner_api_key.clone(),
        creds.ambiente == "staging",
    )
}

/// POST /api/totalpass/webhook/registrar
/// Usa as chaves do tenant para criar/atualizar o webhook CHECKIN na TotalPass.
pub async fn register_webhook(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;

    let creds = services::totalpass_credentials::lookup_for_estudio(&state.pool.inner, eid)
        .await
        .map_err(crate::errors::ApiError::from)?
        .ok_or_else(|| {
            crate::errors::ApiError::BadRequest(
                "Configure place_api_key e partner_api_key antes de registrar o webhook.".into(),
            )
        })?;
    if !creds.ativo {
        return Err(crate::errors::ApiError::BadRequest(
            "Ative a integração TotalPass antes de registrar o webhook.".into(),
        ));
    }

    let webhook_url: Option<String> = sqlx::query_scalar(
        "SELECT webhook_url FROM totalpass_credential WHERE estudio_id = $1",
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?
    .flatten();
    let webhook_url = webhook_url.ok_or_else(|| {
        crate::errors::ApiError::BadRequest(
            "Webhook ainda não gerado. Salve as credenciais novamente.".into(),
        )
    })?;

    let result = client_for(&creds)
        .ensure_checkin_webhook(&webhook_url)
        .await
        .map_err(crate::errors::ApiError::from)?;

    sqlx::query(
        "UPDATE totalpass_credential SET webhook_registered_at = NOW(), atualizado_em = NOW()
         WHERE estudio_id = $1",
    )
    .bind(eid)
    .execute(&state.pool.inner)
    .await?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "webhook_url": webhook_url,
        "totalpass": result,
    })))
}

/// POST /api/totalpass/planos/sincronizar
/// Puxa os planos ativos da TotalPass e faz upsert local preservando o valor
/// de repasse já configurado.
pub async fn sync_plans(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let creds = services::totalpass_credentials::lookup_for_estudio(&state.pool.inner, eid)
        .await
        .map_err(crate::errors::ApiError::from)?
        .ok_or_else(|| crate::errors::ApiError::BadRequest("Credenciais TotalPass ausentes".into()))?;

    let remote = client_for(&creds)
        .list_plans()
        .await
        .map_err(crate::errors::ApiError::from)?;
    let plans = if let Some(arr) = remote.as_array() {
        arr.clone()
    } else {
        remote
            .get("Plans")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default()
    };

    let mut saved = 0usize;
    for p in &plans {
        let Some(plan_id) = p.get("id").and_then(|v| v.as_i64()) else {
            continue;
        };
        let code = p.get("code").and_then(|v| v.as_str()).unwrap_or("");
        let name = p.get("name").and_then(|v| v.as_str()).unwrap_or("");
        sqlx::query(
            r#"INSERT INTO totalpass_plan (estudio_id, plan_id, plan_code, nome)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (estudio_id, plan_id)
               DO UPDATE SET plan_code = EXCLUDED.plan_code, nome = EXCLUDED.nome,
                             atualizado_em = NOW()"#,
        )
        .bind(eid)
        .bind(plan_id as i32)
        .bind(code)
        .bind(name)
        .execute(&state.pool.inner)
        .await?;
        saved += 1;
    }

    Ok(Json(serde_json::json!({
        "ok": true,
        "sincronizados": saved,
        "planos": plans,
    })))
}

/// GET /api/totalpass/planos
pub async fn list_plans(
    State(state): State<AppState>,
    user: AuthUser,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let rows: Vec<(i64, i32, String, String, rust_decimal::Decimal, bool)> = sqlx::query_as(
        "SELECT id, plan_id, plan_code, nome, valor_repasse, ativo
         FROM totalpass_plan WHERE estudio_id = $1 ORDER BY nome",
    )
    .bind(eid)
    .fetch_all(&state.pool.inner)
    .await?;
    Ok(Json(serde_json::json!(rows.into_iter().map(
        |(id, plan_id, plan_code, nome, valor_repasse, ativo)| json!({
            "id": id,
            "plan_id": plan_id,
            "plan_code": plan_code,
            "nome": nome,
            "valor_repasse": valor_repasse,
            "ativo": ativo,
        })
    ).collect::<Vec<_>>())))
}

#[derive(Debug, Deserialize)]
pub struct SyncQuery {
    pub dias: Option<i64>,
}

/// POST /api/totalpass/booking/sincronizar
/// Publica/atualiza na TotalPass as ocorrências com as vagas reais do Mova.
pub async fn sync_booking(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<SyncQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;

    let enabled: Option<bool> = sqlx::query_scalar(
        "SELECT booking_enabled FROM totalpass_credential WHERE estudio_id = $1",
    )
    .bind(eid)
    .fetch_optional(&state.pool.inner)
    .await?
    .flatten();
    if enabled != Some(true) {
        return Err(crate::errors::ApiError::BadRequest(
            "Habilite o booking TotalPass antes de sincronizar.".into(),
        ));
    }

    let creds = services::totalpass_credentials::lookup_for_estudio(&state.pool.inner, eid)
        .await
        .map_err(crate::errors::ApiError::from)?
        .ok_or_else(|| crate::errors::ApiError::BadRequest("Credenciais TotalPass ausentes".into()))?;

    let dias = q.dias.unwrap_or(30).clamp(1, 60);
    let result = services::totalpass_booking_sync::sync_availability(
        &state.pool.inner,
        eid,
        &creds,
        dias,
    )
    .await
    .map_err(crate::errors::ApiError::from)?;

    Ok(Json(serde_json::json!({
        "ok": result.erros.is_empty(),
        "dias": dias,
        "criados": result.criados,
        "atualizados": result.atualizados,
        "erros": result.erros,
    })))
}

#[derive(Debug, Deserialize)]
pub struct PlanPatchBody {
    pub valor_repasse: Option<rust_decimal::Decimal>,
    pub ativo: Option<bool>,
}

/// PATCH /api/totalpass/planos/{id}
pub async fn patch_plan(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Path(id): axum::extract::Path<i64>,
    Json(body): Json<PlanPatchBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let updated: Option<(i64, i32, String, String, rust_decimal::Decimal, bool)> =
        sqlx::query_as(
            r#"UPDATE totalpass_plan
               SET valor_repasse = COALESCE($3, valor_repasse),
                   ativo = COALESCE($4, ativo),
                   atualizado_em = NOW()
               WHERE id = $1 AND estudio_id = $2
               RETURNING id, plan_id, plan_code, nome, valor_repasse, ativo"#,
        )
        .bind(id)
        .bind(eid)
        .bind(body.valor_repasse)
        .bind(body.ativo)
        .fetch_optional(&state.pool.inner)
        .await?;
    let Some((id, plan_id, plan_code, nome, valor_repasse, ativo)) = updated else {
        return Err(crate::errors::ApiError::NotFound(
            "Plano TotalPass não encontrado".into(),
        ));
    };
    Ok(Json(json!({
        "id": id,
        "plan_id": plan_id,
        "plan_code": plan_code,
        "nome": nome,
        "valor_repasse": valor_repasse,
        "ativo": ativo,
    })))
}

/// POST /api/totalpass/booking/sincronizar-reservas?dias=30
/// Puxa da TotalPass as reservas do período e atualiza o espelho local.
pub async fn sync_reservations(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<SyncQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let creds = services::totalpass_credentials::lookup_for_estudio(&state.pool.inner, eid)
        .await
        .map_err(crate::errors::ApiError::from)?
        .ok_or_else(|| crate::errors::ApiError::BadRequest("Credenciais TotalPass ausentes".into()))?;
    let dias = q.dias.unwrap_or(30).clamp(1, 30);
    let from = chrono::Local::now().date_naive();
    let to = from + chrono::Duration::days(dias - 1);
    let result = services::totalpass_booking_sync::pull_reservations(
        &state.pool.inner,
        eid,
        &creds,
        from,
        to,
    )
    .await
    .map_err(crate::errors::ApiError::from)?;
    Ok(Json(serde_json::json!({
        "ok": result.erros.is_empty(),
        "dias": dias,
        "importadas": result.importadas,
        "ignoradas": result.ignoradas,
        "erros": result.erros,
    })))
}

#[derive(Debug, Deserialize)]
pub struct ConfirmSlotBody {
    pub state: String,
    pub reason: Option<String>,
}

/// POST /api/totalpass/booking/{slot_id}/confirmar
/// Confirma/nega reserva quando o place usa `hasSlotConfirmation`.
pub async fn confirm_booking(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Path(slot_id): axum::extract::Path<String>,
    Json(body): Json<ConfirmSlotBody>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    if !["confirmed", "denied"].contains(&body.state.as_str()) {
        return Err(crate::errors::ApiError::BadRequest(
            "state deve ser 'confirmed' ou 'denied'".into(),
        ));
    }
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let exists: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM totalpass_booking WHERE estudio_id = $1 AND slot_id = $2",
    )
    .bind(eid)
    .bind(&slot_id)
    .fetch_optional(&state.pool.inner)
    .await?;
    if exists.is_none() {
        return Err(crate::errors::ApiError::NotFound(
            "Reserva TotalPass não encontrada".into(),
        ));
    }
    let creds = services::totalpass_credentials::lookup_for_estudio(&state.pool.inner, eid)
        .await
        .map_err(crate::errors::ApiError::from)?
        .ok_or_else(|| crate::errors::ApiError::BadRequest("Credenciais TotalPass ausentes".into()))?;
    let client = crate::handlers::totalpass::client_for(&creds);
    let remote = client
        .confirm_slot(&slot_id, &body.state, body.reason.as_deref())
        .await
        .map_err(crate::errors::ApiError::from)?;
    sqlx::query(
        "UPDATE totalpass_booking SET status = $2, atualizado_em = NOW()
         WHERE estudio_id = $1 AND slot_id = $3",
    )
    .bind(eid)
    .bind(&body.state)
    .bind(&slot_id)
    .execute(&state.pool.inner)
    .await?;
    Ok(Json(json!({ "ok": true, "totalpass": remote })))
}

#[derive(Debug, Deserialize)]
pub struct CheckinQuery {
    pub mes: Option<i32>,
    pub ano: Option<i32>,
    pub status: Option<String>,
}

/// GET /api/totalpass/checkins/?mes=11&ano=2026
/// Controle financeiro básico dos check-ins TotalPass (separado de pagamento).
pub async fn list_checkins(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<CheckinQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let now = chrono::Utc::now();
    let mes = q.mes.unwrap_or(now.month() as i32).clamp(1, 12);
    let ano = q.ano.unwrap_or(now.year());
    let inicio = chrono::NaiveDate::from_ymd_opt(ano, mes as u32, 1).unwrap();
    let fim = if mes == 12 {
        chrono::NaiveDate::from_ymd_opt(ano + 1, 1, 1).unwrap()
    } else {
        chrono::NaiveDate::from_ymd_opt(ano, mes as u32 + 1, 1).unwrap()
    };
    let status_filter = q.status.as_deref();

    let rows: Vec<(i64, String, String, String, Option<String>, chrono::DateTime<chrono::Utc>, String, rust_decimal::Decimal, String)> =
        sqlx::query_as(
            r#"SELECT id, plan_code, user_nome, user_documento, user_email,
                      started_at, status, valor_repasse, repasse_status
               FROM totalpass_checkin
               WHERE estudio_id = $1 AND started_at >= $2 AND started_at < $3
                 AND ($4::text IS NULL OR status = $4)
               ORDER BY started_at DESC LIMIT 500"#,
        )
        .bind(eid)
        .bind(inicio)
        .bind(fim)
        .bind(status_filter)
        .fetch_all(&state.pool.inner)
        .await?;

    let total_valor: rust_decimal::Decimal = rows
        .iter()
        .filter(|r| r.6 == "confirmado")
        .map(|r| r.7)
        .sum();
    let confirmados = rows.iter().filter(|r| r.6 == "confirmado").count();
    let checkins: Vec<_> = rows
        .into_iter()
        .map(|(id, plan_code, nome, documento, email, started_at, status, valor, repasse)| {
            json!({
                "id": id,
                "plan_code": plan_code,
                "user_nome": nome,
                "user_documento": documento,
                "user_email": email,
                "started_at": started_at,
                "status": status,
                "valor_repasse": valor,
                "repasse_status": repasse,
            })
        })
        .collect();

    Ok(Json(json!({
        "estudio_id": eid,
        "periodo": { "mes": mes, "ano": ano },
        "resumo": {
            "total": checkins.len(),
            "confirmados": confirmados,
            "valor_confirmado": total_valor,
        },
        "checkins": checkins,
    })))
}

/// GET /api/totalpass/reservas?dias=30
/// Espelho local das reservas importadas da TotalPass.
pub async fn list_bookings(
    State(state): State<AppState>,
    user: AuthUser,
    axum::extract::Query(q): axum::extract::Query<SyncQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    user.require_owner()?;
    let eid = user
        .estudio_atual(&state.pool.inner)
        .await
        .ok_or_else(|| crate::errors::ApiError::Forbidden("Usuário sem estúdio".into()))?;
    let dias = q.dias.unwrap_or(30).clamp(1, 60);
    let from = chrono::Local::now().date_naive();
    let to = from + chrono::Duration::days(dias - 1);
    let rows: Vec<(i64, String, Option<String>, Option<String>, Option<String>, String, chrono::NaiveDate)> = sqlx::query_as(
        r#"SELECT b.id, b.slot_id, b.user_nome, b.user_documento, b.user_email,
                  b.status, o.data
           FROM totalpass_booking b
           JOIN totalpass_occurrence o ON o.id = b.occurrence_id
           WHERE b.estudio_id = $1 AND o.data BETWEEN $2 AND $3
           ORDER BY o.data, b.user_nome LIMIT 1000"#,
    )
    .bind(eid)
    .bind(from)
    .bind(to)
    .fetch_all(&state.pool.inner)
    .await?;
    let reservas: Vec<_> = rows.into_iter().map(|(id, slot_id, nome, doc, email, status, data)| json!({
        "id": id,
        "slot_id": slot_id,
        "user_nome": nome,
        "user_documento": doc,
        "user_email": email,
        "status": status,
        "data": data,
    })).collect();
    Ok(Json(json!({ "total": reservas.len(), "reservas": reservas })))
}
